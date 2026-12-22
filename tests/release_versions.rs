use app::actions::release_versions::{CalverFormat, Semver, VersionBump};
use laravel::time::civil::Date;

// GIVEN versions 1.2.3 and 2.0.0-beta.1+build
// WHEN patch, minor or major is requested
// THEN the respective component of 2.0.0 increments and the trailing components reset
#[test]
fn semver_selects_the_highest_version_and_applies_each_bump() {
    let highest = ["1.2.3", "2.0.0-beta.1+build", "bad", "20.05.2"]
        .into_iter()
        .filter_map(Semver::parse)
        .max();
    for (bump, expected) in [
        (VersionBump::Patch, "2.0.1"),
        (VersionBump::Minor, "2.1.0"),
        (VersionBump::Major, "3.0.0"),
    ] {
        assert_eq!(Semver::next(highest, bump).as_deref(), Some(expected));
    }
    assert_eq!(Semver::next(None, VersionBump::Minor).as_deref(), Some("0.1.0"));
}

// GIVEN a CalVer format of year and ISO week
// WHEN a version is generated for January 1, 2027, in the last week of 2026
// THEN the year is the year of that week
#[test]
fn calver_takes_the_year_of_the_iso_week() {
    let format = CalverFormat::parse("YYYY.WW.PATCH").expect("CalVer format");
    assert_eq!(format.render(Date::new(2027, 1, 1).expect("date"), 1), "2026.53.1");
}

// GIVEN a CalVer format with calendar tokens and PATCH
// WHEN a version is parsed or generated for January 2, 2025
// THEN the date tokens are padded and only versions with the matching date contribute a PATCH
#[test]
fn calver_uses_the_rendered_date_to_find_the_patch() {
    let format = CalverFormat::parse("YY.MM.DD-WW.PATCH").expect("CalVer format");
    let date = Date::new(2025, 1, 2).expect("date");
    assert_eq!(format.render(date, 9), "25.01.02-01.9");
    assert_eq!(format.patch("25.01.02-01.9", Some(date)), Some(9));
    assert_eq!(format.patch("25.01.03-01.9", Some(date)), None);
    assert!(CalverFormat::parse("YYYYMMDD").is_none());
    assert!(CalverFormat::parse("release.PATCH").is_none());
}
