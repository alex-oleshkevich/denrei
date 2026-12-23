use app::actions::recurrence::Recurrence;
use laravel::time::Timestamp;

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
    assert!(Recurrence::parse("FREQ=HOURLY;BYMINUTE=0", starts_on, "UCT").is_ok());
}

// Daily recurrence follows Warsaw wall time and treats UNTIL as inclusive.
// GIVEN a daily 09:00 schedule, optionally with an end date
// WHEN computing occurrences after the current time
// THEN runs follow the winter or summer offset and stop at the end date.
#[test]
fn schedules_follow_the_workspace_timezone() {
    let daily = "FREQ=DAILY;BYHOUR=9;BYMINUTE=0";
    let cases = [
        (
            "2027-01-04",
            "2027-01-04T10:00:00Z",
            daily,
            None,
            &["2027-01-05T08:00:00Z"][..],
        ),
        (
            "2027-03-28",
            "2027-03-28T05:00:00Z",
            daily,
            None,
            &["2027-03-28T07:00:00Z"],
        ),
        (
            "2027-01-04",
            "2027-01-04T10:00:00Z",
            "FREQ=DAILY;BYHOUR=9;BYMINUTE=0;UNTIL=20270105",
            None,
            &["2027-01-05T08:00:00Z"],
        ),
        (
            "2027-01-05",
            "2027-01-04T10:00:00Z",
            "FREQ=DAILY;BYHOUR=9;BYMINUTE=0;UNTIL=20270104",
            None,
            &[],
        ),
        (
            "2027-03-28",
            "2027-03-28T00:30:00Z",
            "FREQ=HOURLY;BYMINUTE=30",
            None,
            &["2027-03-28T01:30:00Z", "2027-03-28T02:30:00Z", "2027-03-28T03:30:00Z"],
        ),
        (
            "2027-03-28",
            "2027-03-28T01:30:00Z",
            "FREQ=HOURLY;INTERVAL=2;BYMINUTE=30",
            Some("2027-03-28T01:30:00Z"),
            &["2027-03-28T03:30:00Z", "2027-03-28T05:30:00Z", "2027-03-28T07:30:00Z"],
        ),
    ];
    for (starts_on, now, rule, previous, next) in cases {
        let recurrence = Recurrence::with_anchor(
            rule,
            starts_on.parse().expect("a date"),
            previous.map(|time| time.parse().expect("a timestamp")),
            "Europe/Warsaw",
        )
        .expect("a rule");
        let upcoming = recurrence.upcoming(now.parse().expect("a timestamp"), if rule == daily { 1 } else { 3 });
        let expected = next
            .iter()
            .map(|time| time.parse::<Timestamp>().expect("a timestamp"))
            .collect::<Vec<_>>();
        assert_eq!(upcoming, expected, "{rule} after {now}");
    }
}
