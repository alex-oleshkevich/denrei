use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;
use std::time::Duration;

use laravel::time::Timestamp;
use laravel::time::civil::Date;
use laravel::time::tz::TimeZone;
use laravel::validation::invalid;
use rrule::{RRuleSet, Tz};

const MAX_RULE_CHARS: usize = 500;
const MAX_TIMEZONE_CHARS: usize = 64;
const MAX_ITERATED_OCCURRENCES: usize = 70_000;
const SECONDS_PER_DAY: u64 = 86_400;
const ALLOWED_PARTS: [&str; 9] = [
    "FREQ",
    "INTERVAL",
    "BYMINUTE",
    "BYHOUR",
    "BYDAY",
    "BYSETPOS",
    "BYMONTHDAY",
    "COUNT",
    "UNTIL",
];
const WEEKDAYS: [&str; 7] = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

pub struct Recurrence(RRuleSet);

impl Recurrence {
    pub fn parse(rule: &str, starts_on: Date, timezone: &str) -> laravel::Result<Self> {
        let zone = parse_timezone(timezone)?;
        Self::with_rule(start_of_day(starts_on, zone)?, rule)
    }

    // `rrule` takes an occurrence as DTSTART and keeps its phase; a local DTSTART string would reject
    // the repeated hour of a clock change.
    pub fn parse_after_run(rule: &str, previous_run: Timestamp, timezone: &str) -> laravel::Result<Self> {
        let zone = parse_timezone(timezone)?;
        Self::with_rule(zoned_anchor(previous_run, zone)?, rule)
    }

    fn with_rule(anchor: RRuleSet, rule: &str) -> laravel::Result<Self> {
        let rule = utc_until(rule, anchor.get_dt_start().timezone())?;

        match anchor.set_from_string(&format!("RRULE:{rule}")) {
            Ok(set) => Ok(Self(set)),
            Err(_) => invalid_rule(),
        }
    }

    pub fn next_after(&self, after: Timestamp) -> Option<Timestamp> {
        self.upcoming(after, 1).pop()
    }

    pub fn upcoming(&self, after: Timestamp, count: usize) -> Vec<Timestamp> {
        self.0
            .clone()
            .limit()
            .into_iter()
            .take(MAX_ITERATED_OCCURRENCES)
            .filter_map(|occurrence| Timestamp::from_second(occurrence.timestamp()).ok())
            .filter(|occurrence| *occurrence > after)
            .take(count)
            .collect()
    }
}

pub fn parse_timezone(name: &str) -> laravel::Result<Tz> {
    if name.len() <= MAX_TIMEZONE_CHARS
        && let Ok(timezone) = name.parse().map(Tz::Tz)
    {
        return Ok(timezone);
    }

    invalid!(timezone => "Choose a timezone from the list.");
}

pub fn today_in(timezone: &str, now: Timestamp) -> laravel::Result<Date> {
    let zone = parse_timezone(timezone)?;
    let anchor = zoned_anchor(now, zone)?;
    Ok(anchor.get_dt_start().date_naive().to_string().parse()?)
}

fn zoned_anchor(time: Timestamp, zone: Tz) -> laravel::Result<RRuleSet> {
    // rrule does not export chrono's DateTime, so build it from a cached UTC epoch.
    static EPOCH: LazyLock<Option<RRuleSet>> =
        LazyLock::new(|| "DTSTART:19700101T000000Z\nRDATE:19700101T000000Z".parse().ok());
    let Some(epoch) = EPOCH.as_ref() else {
        return invalid_rule();
    };
    let seconds = time.as_second();
    let offset = Duration::from_secs(seconds.unsigned_abs());
    let utc = if seconds < 0 {
        *epoch.get_dt_start() - offset
    } else {
        *epoch.get_dt_start() + offset
    };

    Ok(RRuleSet::new(utc.with_timezone(&zone)))
}

fn start_of_day(date: Date, zone: Tz) -> laravel::Result<RRuleSet> {
    let time = date.to_zoned_datetime(TimeZone::UTC)?.timestamp();
    let utc = zoned_anchor(time, Tz::UTC)?;
    let midnight = utc.get_dt_start().naive_utc();
    if let Some(start) = midnight.and_local_timezone(zone).earliest() {
        return Ok(RRuleSet::new(start));
    }

    // Find the first valid second when an offset change skips midnight or the whole date.
    let mut missing = midnight;
    let mut valid = midnight + Duration::from_secs(SECONDS_PER_DAY);
    while valid.and_local_timezone(zone).earliest().is_none() {
        valid += Duration::from_secs(SECONDS_PER_DAY);
    }
    while (valid - missing).num_seconds() > 1 {
        let middle = missing + Duration::from_secs((valid - missing).num_seconds().unsigned_abs() / 2);
        if middle.and_local_timezone(zone).earliest().is_some() {
            valid = middle;
        } else {
            missing = middle;
        }
    }
    match valid.and_local_timezone(zone).earliest() {
        Some(start) => Ok(RRuleSet::new(start)),
        None => invalid_rule(),
    }
}

fn invalid_rule<T>() -> laravel::Result<T> {
    invalid!(recurrence => "Use a schedule the Repeat picker can show.");
}

fn utc_until(rule: &str, zone: Tz) -> laravel::Result<String> {
    let Some(until) = checked_until(rule) else {
        return invalid_rule();
    };
    let Some(until) = until else {
        return Ok(rule.to_string());
    };
    let Ok(next_date) = Date::strptime("%Y%m%d", until).and_then(Date::tomorrow) else {
        return invalid_rule();
    };
    let next_day = start_of_day(next_date, zone)?;
    let end_of_day = next_day.get_dt_start().with_timezone(&Tz::UTC) - Duration::from_secs(1);
    let in_utc = end_of_day.format("%Y%m%dT%H%M%SZ");

    Ok(rule.replace(&format!("UNTIL={until}"), &format!("UNTIL={in_utc}")))
}

// None: the rule is outside the subset. Some(until): it is inside, with its UNTIL date if it has one.
fn checked_until(rule: &str) -> Option<Option<&str>> {
    if rule.len() > MAX_RULE_CHARS {
        return None;
    }

    let mut parts = HashMap::new();
    for part in rule.split(';') {
        let (key, value) = part.split_once('=')?;
        if !ALLOWED_PARTS.contains(&key) || parts.insert(key, value).is_some() {
            return None;
        }
    }

    let number_in = |key: &str, range: std::ops::RangeInclusive<i32>| {
        parts.get(key).is_none_or(|value| {
            value.bytes().all(|byte| byte.is_ascii_digit()) && value.parse().is_ok_and(|number| range.contains(&number))
        })
    };
    let frequency = *parts.get("FREQ")?;
    let by_day = parts.get("BYDAY").map(|value| value.split(',').collect::<Vec<_>>());
    let has_valid_time = parts.contains_key("BYMINUTE") && parts.contains_key("BYHOUR") == (frequency != "HOURLY");
    let has_valid_numbers = number_in("INTERVAL", 1..=99)
        && number_in("BYMINUTE", 0..=59)
        && number_in("BYHOUR", 0..=23)
        && number_in("BYMONTHDAY", 1..=31)
        && number_in("COUNT", 1..=999);
    let has_valid_days = by_day.as_ref().is_none_or(|days| {
        days.iter().all(|day| WEEKDAYS.contains(day)) && days.iter().collect::<HashSet<_>>().len() == days.len()
    });
    let has_month_parts = parts.contains_key("BYSETPOS") || parts.contains_key("BYMONTHDAY");
    let has_valid_placement = match frequency {
        "HOURLY" | "DAILY" => by_day.is_none() && !has_month_parts,
        "WEEKLY" => by_day.is_some() && !has_month_parts,
        "MONTHLY" => match (&by_day, parts.get("BYSETPOS")) {
            (Some(days), Some(position)) => {
                days.len() == 1
                    && !parts.contains_key("BYMONTHDAY")
                    && (*position == "-1" || number_in("BYSETPOS", 1..=4))
            }
            (None, None) => parts.contains_key("BYMONTHDAY"),
            _ => false,
        },
        _ => false,
    };
    let until = parts.get("UNTIL").copied();
    let has_valid_end = !(until.is_some() && parts.contains_key("COUNT"))
        && until.is_none_or(|date| date.len() == 8 && date.bytes().all(|byte| byte.is_ascii_digit()));

    (has_valid_time && has_valid_numbers && has_valid_days && has_valid_placement && has_valid_end).then_some(until)
}
