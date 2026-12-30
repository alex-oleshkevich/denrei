use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("acceptance_criteria", |table| {
            table.text("evidence_url").nullable();
            table
                .foreign_uuid("evidence_reference_id")
                .nullable()
                .references("references")
                .null_on_delete();
            table.text("evidence_note").nullable();
            table.index(["evidence_reference_id"]);
            table.check(
                "acceptance_criteria_evidence_url_check",
                db::raw!("char_length(evidence_url) <= 2048"),
            );
            table.check(
                "acceptance_criteria_evidence_note_check",
                db::raw!("char_length(evidence_note) between 1 and 500"),
            );
            table.check(
                "acceptance_criteria_evidence_source_check",
                db::raw!("num_nonnulls(evidence_url, evidence_reference_id) <= 1"),
            );
            table.check(
                "acceptance_criteria_evidence_passed_check",
                db::raw!("status = 'passed' or num_nonnulls(evidence_url, evidence_reference_id, evidence_note) = 0"),
            );
        })
        .await
}
