use serde_json::{Map, Value};

const SECONDS_PER_DAY: u64 = 86_400;
const SECONDS_PER_HOUR: u64 = 3_600;
const SECONDS_PER_MINUTE: u64 = 60;
const DAYS_FROM_MARCH_YEAR_ZERO_TO_UNIX_EPOCH: u64 = 719_468;
const DAYS_PER_ERA: u64 = 146_097;
const LAST_DAY_OF_ERA: u64 = 146_096;
const DAYS_PER_FOUR_YEARS: u64 = 1_460;
const DAYS_PER_CENTURY: u64 = 36_524;
const DAYS_PER_YEAR: u64 = 365;
const YEARS_PER_ERA: u64 = 400;
const MONTH_STEPS_PER_YEAR: u64 = 10;

pub fn strip_invisible(text: &str) -> String {
    text.chars().filter(|character| !is_invisible(*character)).collect()
}

pub fn strip_invisible_json(value: &mut Value) {
    match value {
        Value::String(text) => *text = strip_invisible(text),
        Value::Array(items) => items.iter_mut().for_each(strip_invisible_json),
        Value::Object(fields) => {
            let mut stripped = Map::new();
            for (key, mut field) in std::mem::take(fields) {
                strip_invisible_json(&mut field);
                stripped.entry(strip_invisible(&key)).or_insert(field);
            }
            *fields = stripped;
        }
        _ => {}
    }
}

fn is_invisible(character: char) -> bool {
    matches!(
        character,
        '\u{200B}'..='\u{200F}'
            | '\u{061C}'
            | '\u{202A}'..='\u{202E}'
            | '\u{2060}'
            | '\u{2066}'..='\u{2069}'
            | '\u{FEFF}'
    )
}

pub fn rfc3339(unix_seconds: u64) -> String {
    let (year, month, day) = civil_date(unix_seconds / SECONDS_PER_DAY);
    let seconds_of_day = unix_seconds % SECONDS_PER_DAY;
    let hour = seconds_of_day / SECONDS_PER_HOUR;
    let minute = seconds_of_day % SECONDS_PER_HOUR / SECONDS_PER_MINUTE;
    let second = seconds_of_day % SECONDS_PER_MINUTE;

    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}Z")
}

fn civil_date(days_since_epoch: u64) -> (u64, u64, u64) {
    let days = days_since_epoch + DAYS_FROM_MARCH_YEAR_ZERO_TO_UNIX_EPOCH;
    let era = days / DAYS_PER_ERA;
    let day_of_era = days % DAYS_PER_ERA;
    let year_of_era = (day_of_era - day_of_era / DAYS_PER_FOUR_YEARS + day_of_era / DAYS_PER_CENTURY
        - day_of_era / LAST_DAY_OF_ERA)
        / DAYS_PER_YEAR;
    let day_of_year = day_of_era - (DAYS_PER_YEAR * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_from_march = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_from_march + 2) / 5 + 1;
    let month = if month_from_march < MONTH_STEPS_PER_YEAR {
        month_from_march + 3
    } else {
        month_from_march - 9
    };
    let year = year_of_era + era * YEARS_PER_ERA + u64::from(month <= 2);

    (year, month, day)
}
