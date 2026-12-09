INSERT INTO links (workspace_id, source_issue_id, source_comment_id, target_issue_id)
WITH sources AS (
    SELECT workspace_id, id AS source_issue_id, NULL::uuid AS source_comment_id, description AS body FROM issues
    UNION ALL
    SELECT workspace_id, NULL::uuid, id, body FROM comments
),
prose AS (
    SELECT workspace_id, source_issue_id, source_comment_id,
           regexp_replace(regexp_replace(body, '```.*?```', '', 'g'), '`[^`\n]*`', '', 'g') AS text
    FROM sources
),
candidates AS (
    SELECT prose.workspace_id, prose.source_issue_id, prose.source_comment_id, m[1] AS ref, NULL::text AS number
    FROM prose, regexp_matches(prose.text, '\[\[issue:([^\[\]\s]+)\]\]', 'g') AS m
    UNION ALL
    SELECT prose.workspace_id, prose.source_issue_id, prose.source_comment_id, m[1], m[2]
    FROM prose, regexp_matches(prose.text, '(?:^|[^A-Za-z0-9-])([A-Z][A-Z0-9]{1,4})-([1-9][0-9]{0,8})(?=$|[^A-Za-z0-9-])', 'g') AS m
),
targets AS (
    SELECT c.workspace_id, c.source_issue_id, c.source_comment_id, i.id AS target_issue_id
    FROM candidates c
    JOIN issues i ON i.workspace_id = c.workspace_id AND i.id::text = c.ref
    WHERE c.number IS NULL
    UNION
    SELECT c.workspace_id, c.source_issue_id, c.source_comment_id, i.id
    FROM candidates c
    JOIN projects p ON p.workspace_id = c.workspace_id AND p.key = c.ref
    JOIN issues i ON i.project_id = p.id AND i.number = c.number::int
    WHERE c.number IS NOT NULL
),
ranked AS (
    SELECT t.*, row_number() OVER (PARTITION BY t.source_issue_id, t.source_comment_id ORDER BY t.target_issue_id) AS position
    FROM targets t
    WHERE t.target_issue_id IS DISTINCT FROM t.source_issue_id
)
SELECT workspace_id, source_issue_id, source_comment_id, target_issue_id
FROM ranked
WHERE position <= 200
