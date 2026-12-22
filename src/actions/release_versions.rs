use laravel::prelude::Enum;
use laravel::time::civil::Date;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Default, PartialEq, Deserialize, Serialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum VersionBump {
    Patch,
    #[default]
    Minor,
    Major,
}

#[derive(Clone, Copy, Eq, Ord, PartialEq, PartialOrd)]
pub struct Semver(u64, u64, u64);

fn number(text: &str) -> Option<u64> {
    if text.is_empty() || !text.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    text.parse().ok()
}

fn semver_number(text: &str) -> Option<u64> {
    if text.len() > 1 && text.starts_with('0') {
        return None;
    }
    number(text)
}

fn valid_identifiers(text: &str, prerelease: bool) -> bool {
    text.split('.').all(|part| {
        !part.is_empty()
            && part.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
            && !(prerelease
                && part.starts_with('0')
                && part.len() > 1
                && part.bytes().all(|byte| byte.is_ascii_digit()))
    })
}

impl Semver {
    pub fn parse(version: &str) -> Option<Self> {
        let version = match version.split_once('+') {
            Some((core, build)) if valid_identifiers(build, false) => core,
            Some(_) => return None,
            None => version,
        };
        let core = match version.split_once('-') {
            Some((core, prerelease)) if valid_identifiers(prerelease, true) => core,
            Some(_) => return None,
            None => version,
        };
        let (major, rest) = core.split_once('.')?;
        let (minor, patch) = rest.split_once('.')?;
        Some(Self(
            semver_number(major)?,
            semver_number(minor)?,
            semver_number(patch)?,
        ))
    }

    pub fn next(previous: Option<Self>, bump: VersionBump) -> Option<String> {
        let Some(Self(major, minor, patch)) = previous else {
            return Some("0.1.0".to_owned());
        };
        Some(match bump {
            VersionBump::Patch => format!("{major}.{minor}.{}", patch.checked_add(1)?),
            VersionBump::Minor => format!("{major}.{}.0", minor.checked_add(1)?),
            VersionBump::Major => format!("{}.0.0", major.checked_add(1)?),
        })
    }
}

#[derive(Clone, Copy)]
enum CalverPart {
    Year,
    ShortYear,
    Month,
    Day,
    Week,
    Patch,
    Text(char),
}

impl CalverPart {
    fn width(self) -> usize {
        match self {
            Self::Year => 4,
            Self::ShortYear | Self::Month | Self::Day | Self::Week => 2,
            Self::Patch => 0,
            Self::Text(character) => character.len_utf8(),
        }
    }

    fn render(self, date: Date, year: i16, patch: u64) -> String {
        match self {
            Self::Year => format!("{year:04}"),
            Self::ShortYear => format!("{:02}", year.rem_euclid(100)),
            Self::Month => format!("{:02}", date.month()),
            Self::Day => format!("{:02}", date.day()),
            Self::Week => format!("{:02}", date.iso_week_date().week()),
            Self::Patch => patch.to_string(),
            Self::Text(character) => character.to_string(),
        }
    }
}

pub struct CalverFormat {
    parts: Vec<CalverPart>,
    patch_count: usize,
    date_width: usize,
}

impl CalverFormat {
    pub fn parse(mut format: &str) -> Option<Self> {
        let mut parts = Vec::new();
        let mut has_date = false;
        let mut patch_count = 0;
        let mut date_width = 0;
        while let Some(character) = format.chars().next() {
            let token = [
                ("YYYY", CalverPart::Year),
                ("YY", CalverPart::ShortYear),
                ("MM", CalverPart::Month),
                ("DD", CalverPart::Day),
                ("WW", CalverPart::Week),
                ("PATCH", CalverPart::Patch),
            ]
            .into_iter()
            .find_map(|(token, part)| format.strip_prefix(token).map(|rest| (part, rest)));
            let (part, rest) = token.unwrap_or((CalverPart::Text(character), &format[character.len_utf8()..]));
            match part {
                CalverPart::Patch => patch_count += 1,
                CalverPart::Text(_) => {}
                _ => has_date = true,
            }
            date_width += part.width();
            parts.push(part);
            format = rest;
        }

        (has_date && patch_count > 0).then_some(Self {
            parts,
            date_width,
            patch_count,
        })
    }

    pub fn patch(&self, mut version: &str, date: Option<Date>) -> Option<u64> {
        let patch_bytes = version.len().checked_sub(self.date_width)?;
        if patch_bytes == 0 || !patch_bytes.is_multiple_of(self.patch_count) {
            return None;
        }
        let patch_width = patch_bytes / self.patch_count;
        let mut patch = None;
        for &part in &self.parts {
            let width = if matches!(part, CalverPart::Patch) {
                patch_width
            } else {
                part.width()
            };
            let (text, rest) = version.split_at_checked(width)?;
            match part {
                CalverPart::Patch => {
                    let value = semver_number(text)?;
                    if patch.is_some_and(|patch| patch != value) {
                        return None;
                    }
                    patch = Some(value);
                }
                CalverPart::Text(character) if text.eq_ignore_ascii_case(&character.to_string()) => {}
                CalverPart::Text(_) => return None,
                _ if date.is_some_and(|day| part.render(day, self.year(day), 0) != text) => return None,
                _ => {
                    number(text)?;
                }
            }
            version = rest;
        }
        patch
    }

    /// The first days of January can belong to the last week of the year before.
    fn year(&self, date: Date) -> i16 {
        let has = |wanted: fn(&CalverPart) -> bool| self.parts.iter().any(wanted);
        if has(|part| matches!(part, CalverPart::Week)) && !has(|part| matches!(part, CalverPart::Month)) {
            date.iso_week_date().year()
        } else {
            date.year()
        }
    }

    pub fn render(&self, date: Date, patch: u64) -> String {
        let year = self.year(date);
        self.parts.iter().map(|&part| part.render(date, year, patch)).collect()
    }
}
