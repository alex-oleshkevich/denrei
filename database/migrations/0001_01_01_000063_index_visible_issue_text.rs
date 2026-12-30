use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.query(
        r#"CREATE FUNCTION issue_search_plain_text(markdown text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE AS $$
DECLARE
    max_destination_depth constant integer := 33;
    whitespace constant integer[] := ARRAY[9, 10, 11, 12, 13, 32];
    bytes constant bytea := convert_to(markdown, 'UTF8');
    byte_count constant integer := octet_length(bytes);
    plain_text text := '';
    copy_from integer := 1;
    link text[];
    link_start integer;
    destination_start integer := 1;
    scan_at integer;
    suffix text;
    token integer;
    depth integer;
BEGIN
    FOR link IN SELECT regexp_matches(markdown, $re$(.*?)(!?\[([^][\n]*)\]\()$re$, 'g') LOOP
        link_start := destination_start + octet_length(link[1]);
        destination_start := link_start + octet_length(link[2]);
        CONTINUE WHEN link_start < copy_from;

        scan_at := destination_start;
        depth := 1;
        WHILE scan_at <= byte_count AND get_byte(bytes, scan_at - 1) = ANY(whitespace) LOOP
            scan_at := scan_at + 1;
        END LOOP;

        IF scan_at <= byte_count AND get_byte(bytes, scan_at - 1) = ascii('<') THEN
            suffix := substring(convert_from(substr(bytes, scan_at), 'UTF8') FROM $re$^<[^<>\n]*>$re$);
            CONTINUE WHEN suffix IS NULL;
            scan_at := scan_at + octet_length(suffix);
        END IF;

        WHILE scan_at <= byte_count LOOP
            token := get_byte(bytes, scan_at - 1);
            IF token = ANY(whitespace) THEN
                EXIT WHEN depth <> 1;
                suffix := substring(convert_from(substr(bytes, scan_at), 'UTF8')
                    FROM $re$^[[:space:]]+(?:(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^()\\])*\))[[:space:]]*)?\)$re$);
                EXIT WHEN suffix IS NULL;
                scan_at := scan_at + octet_length(suffix);
                depth := 0;
                EXIT;
            END IF;

            CASE token
                WHEN ascii('\') THEN scan_at := scan_at + 1;
                WHEN ascii('(') THEN depth := depth + 1;
                WHEN ascii(')') THEN depth := depth - 1;
                ELSE NULL;
            END CASE;
            scan_at := scan_at + 1;
            -- shortcut: 32 nested parentheses, use a single-pass parser if deeper destinations need support.
            EXIT WHEN depth = 0 OR depth > max_destination_depth;
        END LOOP;

        IF depth = 0 THEN
            plain_text := plain_text || convert_from(substr(bytes, copy_from, link_start - copy_from), 'UTF8') || link[3];
            copy_from := scan_at;
        END IF;
    END LOOP;

    plain_text := regexp_replace(plain_text || convert_from(substr(bytes, copy_from), 'UTF8'),
        $re$\[\[[a-z]+:[^]]*\]\]|\(?file:[0-9a-fA-F-]{36}\)?|</?[a-zA-Z][^>]*>$re$, ' ', 'g');
    plain_text := regexp_replace(plain_text,
        $re$(?<![[:alnum:]_])(_{1,3})(?=[^[:space:]_])((?:[^_\n]|_(?=[[:alnum:]]))+)(?<=\S)\1(?![[:alnum:]_])$re$,
        $re$\2$re$, 'g');
    RETURN translate(plain_text, '*`', '');
END;
$$;

DROP INDEX issues_search_index, comments_search_index;

CREATE INDEX issues_search_index ON issues USING gin (
    (to_tsvector('simple', coalesce(title, '')) || to_tsvector('simple', issue_search_plain_text(coalesce(description, ''))))
);
CREATE INDEX comments_search_index ON comments USING gin (to_tsvector('simple', issue_search_plain_text(coalesce(body, ''))));"#,
    )
    .unprepared()
    .await?;

    Ok(())
}
