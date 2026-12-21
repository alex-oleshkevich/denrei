use std::collections::{HashMap, HashSet};
use std::iter::successors;

use laravel::time::civil::Date;
use laravel::time::tz::TimeZone;
use laravel::time::{Timestamp, ToSpan};
use laravel::validation::invalid;
use rrule::{RRuleSet, Tz};

const MAX_RULE_CHARS: usize = 500;
const MAX_TIMEZONE_CHARS: usize = 64;
const MAX_ITERATED_OCCURRENCES: usize = 70_000;
const SECONDS_PER_HOUR: i64 = 3600;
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

pub struct Recurrence(Option<Schedule>);

enum Schedule {
    Calendar(RRuleSet),
    Hourly {
        first: Timestamp,
        interval_seconds: i64,
        count: usize,
        until: Timestamp,
        timezone: TimeZone,
    },
}

impl Recurrence {
    pub fn parse(rule: &str, starts_on: Date, timezone: &str) -> laravel::Result<Self> {
        Self::with_anchor(rule, starts_on, None, timezone)
    }

    pub fn with_anchor(
        rule: &str,
        starts_on: Date,
        previous_run: Option<Timestamp>,
        timezone: &str,
    ) -> laravel::Result<Self> {
        let (timezone, calendar_zone) = parse_timezone(timezone)?;
        let Some(parts) = checked_parts(rule) else {
            return invalid_rule();
        };
        let until = parts.get("UNTIL").copied();
        let end = if let Some(until) = until {
            let Ok(tomorrow) = Date::strptime("%Y%m%d", until).and_then(Date::tomorrow) else {
                return invalid_rule();
            };
            tomorrow
                .to_zoned_datetime(timezone.clone())?
                .timestamp()
                .checked_sub(1.seconds())?
        } else {
            Timestamp::MAX
        };
        if parts["FREQ"] == "HOURLY" {
            let (Ok(minute), Ok(interval), Ok(count)) = (
                parts["BYMINUTE"].parse::<i64>(),
                parts.get("INTERVAL").unwrap_or(&"1").parse::<i64>(),
                parts.get("COUNT").unwrap_or(&"0").parse::<usize>(),
            ) else {
                return invalid_rule();
            };
            let first = starts_on
                .to_zoned_datetime(timezone.clone())?
                .timestamp()
                .checked_add(minute.minutes())?;
            return Ok(Self(Some(Schedule::Hourly {
                first,
                interval_seconds: interval * SECONDS_PER_HOUR,
                count,
                until: end,
                timezone,
            })));
        }

        // Calendar rules without COUNT can resume from a stored occurrence to keep iteration short.
        let start = match previous_run.filter(|_| !parts.contains_key("COUNT")) {
            Some(previous) => previous,
            None => starts_on.to_zoned_datetime(timezone)?.timestamp(),
        };
        if end < start {
            return Ok(Self(None));
        }
        let rule = match until {
            Some(until) => rule.replace(
                &format!("UNTIL={until}"),
                &format!("UNTIL={}", end.strftime("%Y%m%dT%H%M%SZ")),
            ),
            None => rule.to_owned(),
        };

        let utc = start.strftime("%Y%m%dT%H%M%SZ");
        let Ok(anchor) = format!("DTSTART:{utc}\nRDATE:{utc}").parse::<RRuleSet>() else {
            return invalid_rule();
        };
        let anchor = RRuleSet::new(anchor.get_dt_start().with_timezone(&calendar_zone));

        match anchor.set_from_string(&format!("RRULE:{rule}")) {
            Ok(set) => Ok(Self(Some(Schedule::Calendar(set)))),
            Err(_) => invalid_rule(),
        }
    }

    pub fn next_after(&self, after: Timestamp) -> Option<Timestamp> {
        self.upcoming(after, 1).pop()
    }

    pub fn upcoming(&self, after: Timestamp, count: usize) -> Vec<Timestamp> {
        match &self.0 {
            Some(Schedule::Calendar(rule)) => {
                let mut previous = None;
                rule.clone()
                    .limit()
                    .into_iter()
                    .take(MAX_ITERATED_OCCURRENCES)
                    .filter_map(|occurrence| Timestamp::from_second(occurrence.timestamp()).ok())
                    .filter(|&occurrence| previous.replace(occurrence) != Some(occurrence))
                    .filter(|occurrence| *occurrence > after)
                    .take(count)
                    .collect()
            }
            Some(Schedule::Hourly {
                first,
                interval_seconds,
                count: limit,
                until,
                timezone,
            }) => {
                let interval = *interval_seconds;
                let start = if *limit == 0 {
                    let elapsed = (after.as_second() - first.as_second()).max(0);
                    first.as_second() + elapsed / interval * interval
                } else {
                    first.as_second()
                };
                successors(Some(start), |second| Some(second + interval))
                    .map_while(|second| Timestamp::from_second(second).ok())
                    .take_while(|occurrence| occurrence <= until)
                    .filter(|occurrence| {
                        let local = timezone.to_datetime(*occurrence);
                        timezone
                            .to_ambiguous_timestamp(local)
                            .earlier()
                            .is_ok_and(|earlier| earlier == *occurrence)
                    })
                    .take(if *limit == 0 { usize::MAX } else { *limit })
                    .filter(|occurrence| *occurrence > after)
                    .take(count)
                    .collect()
            }
            None => Vec::new(),
        }
    }
}

pub(super) fn parse_timezone(name: &str) -> laravel::Result<(TimeZone, Tz)> {
    if name.len() <= MAX_TIMEZONE_CHARS
        && let Ok(calendar_zone) = name.parse().map(Tz::Tz)
        && let Ok(timezone) = TimeZone::get(name)
    {
        return Ok((timezone, calendar_zone));
    }

    invalid!(timezone => "Choose a timezone from the list.");
}

fn invalid_rule<T>() -> laravel::Result<T> {
    invalid!(recurrence => "Use a schedule the Repeat picker can show.");
}

fn checked_parts(rule: &str) -> Option<HashMap<&str, &str>> {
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

    (has_valid_time && has_valid_numbers && has_valid_days && has_valid_placement && has_valid_end).then_some(parts)
}
