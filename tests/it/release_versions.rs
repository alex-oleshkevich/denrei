use app::actions::release_versions::{Semver, VersionBump};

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
