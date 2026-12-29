//! Explicit text fields only. Do not return raw reports, settings, chat or embedded source manifests.
//! An empty field list requests a count without reading any record contents.
pub(super) const COLUMNS: &[(&str, &str)] = &[
    ("surveys", "id query markdown created_at"),
    (
        "wiki_pages",
        "id research_interest_id slug title summary content current_revision created_at updated_at",
    ),
    (
        "wiki_page_revisions",
        "id page_id revision_number title summary content change_summary created_at",
    ),
    (
        "wiki_page_links",
        "id from_page_id to_page_id target_slug relation_kind",
    ),
    ("research_interests", "id topic parent_id"),
    (
        "papers",
        "id title authors abstract year venue doi tags file_path file_sha256 notes research_interest_id created_at",
    ),
    (
        "knowledge_notes",
        "id title content tags research_interest_id updated_at",
    ),
    (
        "paper_notes",
        "id paper_id page content highlight_text highlight_positions style highlight_color fill_color updated_at",
    ),
    ("paper_corpus", "id paper_id text note page tags created_at"),
    (
        "writing_drafts",
        "id project_name main_tex bibtex tex_files notes research_interest_id updated_at",
    ),
    (
        "writing_versions",
        "id draft_id main_tex bibtex tex_files notes created_at",
    ),
    (
        "experiment_records",
        "id title config result notes created_at",
    ),
    (
        "experiment_snapshots",
        "id experiment_id title config_snapshot result_snapshot notes_snapshot created_at",
    ),
    ("submissions", "id title venue_name status deadline"),
    (
        "review_comments",
        "id submission_id reviewer round content response resolved",
    ),
    (
        "paper_versions",
        "id submission_id label tag content notes created_at",
    ),
    (
        super::super::ATTACHMENTS,
        "id experiment_id snapshot_id file_path label",
    ),
    ("experiment_code_sessions", ""),
    ("paper_figures", ""),
    ("paper_chunks", ""),
    (
        "submission_checklist",
        "id submission_id label checked sort_order",
    ),
    ("review_rounds", "id submission_id round verdict received_at"),
];
