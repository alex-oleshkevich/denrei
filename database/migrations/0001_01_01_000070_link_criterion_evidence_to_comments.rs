use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .alter("acceptance_criteria", |table| {
            table
                .foreign_uuid("evidence_comment_id")
                .nullable()
                .references("comments")
                .null_on_delete();
            table.index(["evidence_comment_id"]);
        })
        .await?;

    tx.query(
        r#"WITH proofs AS (
            SELECT criteria.id AS criterion_id,
                gen_random_uuid() AS comment_id,
                criteria.workspace_id,
                criteria.issue_id,
                coalesce(marked.actor_id, issues.reporter_id) AS author_id,
                coalesce(marked.created_at, criteria.updated_at) AS created_at,
                concat_ws(E'\n\n', criteria.evidence_note, CASE
                    WHEN "references".file_id IS NOT NULL
                        THEN '![' || translate("references".name, E'[]\r\n', '') || '](file:' || "references".file_id || ')'
                    ELSE coalesce("references".url, criteria.evidence_url)
                END) AS body
            FROM acceptance_criteria AS criteria
            JOIN issues ON issues.id = criteria.issue_id
            LEFT JOIN "references" ON "references".id = criteria.evidence_reference_id
            LEFT JOIN LATERAL (
                SELECT actor_id, created_at FROM activity
                WHERE activity.issue_id = criteria.issue_id
                    AND activity.kind IN ('criterion.marked', 'criterion.added')
                    AND activity.data ->> 'criterion_id' = criteria.id::text
                    AND activity.data ?| array['evidence_url', 'evidence_reference_id', 'evidence_note']
                ORDER BY activity.created_at DESC, activity.id DESC
                LIMIT 1
            ) AS marked ON true
            WHERE num_nonnulls(criteria.evidence_url, criteria.evidence_reference_id, criteria.evidence_note) > 0
        ), written AS (
            INSERT INTO comments (id, workspace_id, issue_id, author_id, body, created_at, updated_at)
            SELECT comment_id, workspace_id, issue_id, author_id, body, created_at, created_at FROM proofs
        )
        UPDATE acceptance_criteria SET evidence_comment_id = proofs.comment_id
        FROM proofs WHERE acceptance_criteria.id = proofs.criterion_id"#,
    )
    .unprepared()
    .await?;

    tx.schema()
        .alter("acceptance_criteria", |table| {
            // A check over several columns does not go with its columns; the single ones, the index and the key do.
            table.drop_check("acceptance_criteria_evidence_source_check");
            table.drop_check("acceptance_criteria_evidence_passed_check");
            table.drop_column("evidence_url");
            table.drop_column("evidence_reference_id");
            table.drop_column("evidence_note");
            table.check(
                "acceptance_criteria_evidence_passed_check",
                db::raw!("status = 'passed' or evidence_comment_id is null"),
            );
        })
        .await
}
