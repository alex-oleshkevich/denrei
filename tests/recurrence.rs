use app::actions::recurrence::Recurrence;

// The server accepts the Repeat picker's RRULE subset.
// GIVEN hourly, daily, weekly and monthly picker rules and rules outside the subset
// WHEN the rules are parsed for Jan 4, 2027 in UTC
// THEN the picker rules are accepted and the unsupported rules are rejected.
#[test]
fn accepts_only_the_repeat_picker_rrule_subset() {
    let starts_on = "2027-01-04".parse().expect("a date");

    for (rule, accepted) in [
        ("FREQ=HOURLY;INTERVAL=2;BYMINUTE=0", true),
        ("FREQ=DAILY;BYHOUR=9;BYMINUTE=0;COUNT=2", true),
        ("FREQ=WEEKLY;BYDAY=MO,WE;BYHOUR=9;BYMINUTE=30;UNTIL=20270106", true),
        ("FREQ=MONTHLY;BYMONTHDAY=1;BYHOUR=9;BYMINUTE=0", true),
        ("FREQ=MONTHLY;BYDAY=FR;BYSETPOS=-1;BYHOUR=17;BYMINUTE=0", true),
        ("FREQ=MINUTELY;BYMINUTE=0", false),
        ("FREQ=DAILY;BYMINUTE=0", false),
        ("FREQ=WEEKLY;BYHOUR=9;BYMINUTE=0", false),
        ("FREQ=MONTHLY;BYHOUR=9;BYMINUTE=0", false),
        ("FREQ=HOURLY;BYMINUTE=0;BYMONTHDAY=5", false),
        ("FREQ=DAILY;BYHOUR=9;BYMINUTE=0;BYSECOND=5", false),
        ("FREQ=DAILY;BYHOUR=9;BYMINUTE=0;BYMINUTE=1", false),
        ("FREQ=DAILY;BYHOUR=9;BYMINUTE=0;DTSTART=20270104T090000Z", false),
        ("FREQ=DAILY;BYHOUR=9;BYMINUTE=0;COUNT=2;UNTIL=20270106", false),
    ] {
        assert_eq!(Recurrence::parse(rule, starts_on, "UTC").is_ok(), accepted, "{rule}");
    }
}
