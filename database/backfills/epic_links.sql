INSERT INTO links (workspace_id, source_epic_id, target_page_id, target_issue_id)
WITH prose AS (
    SELECT workspace_id, id AS source_epic_id,
           regexp_replace(regexp_replace(description, '```.*?```', '', 'g'), '`[^`\n]*`', '', 'g') AS text
    FROM epics
),
candidates AS (
    SELECT prose.workspace_id, prose.source_epic_id, m[1] AS kind, m[2] AS ref, NULL::text AS number
    FROM prose, regexp_matches(prose.text, '\[\[(page|issue):([^\[\]\s]+)\]\]', 'g') AS m
    UNION ALL
    SELECT prose.workspace_id, prose.source_epic_id, 'key', m[1], m[2]
    FROM prose, regexp_matches(prose.text, '(?:^|[^A-Za-z0-9-])([A-Z][A-Z0-9]{1,4})-([1-9][0-9]{0,8})(?=$|[^A-Za-z0-9-])', 'g') AS m
),
targets AS (
    SELECT c.workspace_id, c.source_epic_id, pg.id AS target_page_id, NULL::uuid AS target_issue_id
    FROM candidates c
    JOIN pages pg ON pg.workspace_id = c.workspace_id AND pg.id::text = c.ref
    WHERE c.kind = 'page'
    UNION
    SELECT c.workspace_id, c.source_epic_id, NULL::uuid, i.id
    FROM candidates c
    JOIN issues i ON i.workspace_id = c.workspace_id AND i.id::text = c.ref
    WHERE c.kind = 'issue'
    UNION
    SELECT c.workspace_id, c.source_epic_id, NULL::uuid, i.id
    FROM candidates c
    JOIN projects p ON p.workspace_id = c.workspace_id AND p.key = c.ref
    JOIN issues i ON i.project_id = p.id AND i.number = c.number::int
    WHERE c.kind = 'key'
),
ranked AS (
    SELECT t.*, row_number() OVER (PARTITION BY t.source_epic_id ORDER BY t.target_page_id, t.target_issue_id) AS position
    FROM targets t
)
SELECT workspace_id, source_epic_id, target_page_id, target_issue_id
FROM ranked
WHERE position <= 200
