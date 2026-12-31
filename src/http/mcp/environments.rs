use laravel::str::Uuid;
use laravel::validation::Validate;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::{schemars, tool, tool_router};
use serde::Deserialize;
use serde_json::json;

use super::apps::scoped_project;
use super::{Caller, Denrei, ToolError, ToolResult, invalid, not_found, parse_enum, parse_id, reply};
use crate::actions::deployments::{DeploymentReport, deployment_view, report_deployment, report_progress};
use crate::actions::environments::environment_rows;

async fn scoped_deployment(caller: &Caller, deployment_id: &str) -> Result<(Uuid, Uuid), ToolError> {
    let deployment_id = parse_id("deployment_id", deployment_id)?;
    let workspace_id = caller.workspace_id;
    let project_id = laravel::db::query!(
        "SELECT e.project_id FROM deployments d JOIN environments e ON e.id = d.environment_id
         WHERE d.id = {deployment_id} AND e.workspace_id = {workspace_id}"
    )
    .scalar::<Uuid>()
    .await?
    .ok_or_else(not_found)?;
    caller.check(Some(project_id))?;

    Ok((project_id, deployment_id))
}

#[derive(Deserialize, schemars::JsonSchema)]
struct EnvironmentList {
    /// A project key.
    project: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct DeploymentId {
    deployment_id: String,
}

#[derive(Deserialize, schemars::JsonSchema)]
struct DeploymentReportParams {
    /// A project key. Give it with environment, or give deployment_id.
    project: Option<String>,
    environment: Option<String>,
    deployment_id: Option<String>,
    /// https://github.com/{owner}/{repo}/pull/{number}. Creates the preview if the environment is unknown.
    pull_request: Option<String>,
    /// running, succeeded, failed or removed.
    status: String,
    url: Option<String>,
    r#ref: Option<String>,
    sha: Option<String>,
    /// The keys of the issues that are now in the environment. Counted on succeeded.
    issues: Option<Vec<String>>,
    error: Option<String>,
    log_url: Option<String>,
}

#[tool_router(router = environment_router, vis = "pub(super)")]
impl Denrei {
    #[tool(
        description = "List where a project runs: environments, their addresses and latest deployments.",
        annotations(read_only_hint = true)
    )]
    async fn environment_list(&self, Parameters(params): Parameters<EnvironmentList>, caller: Caller) -> ToolResult {
        let project = scoped_project(&caller, &params.project).await?;
        let environments = environment_rows(caller.workspace_id, project.id, None).await?;

        reply(json!({ "environments": environments }))
    }

    #[tool(
        description = "Read a deployment with its status, error and issues.",
        annotations(read_only_hint = true)
    )]
    async fn deployment_get(&self, Parameters(params): Parameters<DeploymentId>, caller: Caller) -> ToolResult {
        let (project_id, deployment_id) = scoped_deployment(&caller, &params.deployment_id).await?;
        let deployment = deployment_view(caller.workspace_id, project_id, deployment_id).await?;

        reply(json!({ "deployment": deployment }))
    }

    #[tool(description = "Report a deploy of a commit to an environment.")]
    async fn deployment_report(
        &self,
        Parameters(params): Parameters<DeploymentReportParams>,
        caller: Caller,
    ) -> ToolResult {
        let report = DeploymentReport {
            environment: params.environment,
            pull_request: params.pull_request,
            status: parse_enum(&params.status, "status must be running, succeeded, failed or removed.")?,
            url: params.url,
            r#ref: params.r#ref,
            sha: params.sha,
            issues: params.issues,
            error: params.error,
            log_url: params.log_url,
        };
        report.validate().await?;

        if let Some(deployment_id) = params.deployment_id {
            let (project_id, deployment_id) = scoped_deployment(&caller, &deployment_id).await?;
            let deployment =
                report_progress(caller.workspace_id, project_id, deployment_id, caller.user_id, report).await?;

            return reply(json!({ "deployment": deployment }));
        }
        let (Some(project), Some(_)) = (params.project, &report.environment) else {
            return Err(invalid("Give deployment_id, or project and environment."));
        };
        let project = scoped_project(&caller, &project).await?;

        match report_deployment(caller.workspace_id, project.id, caller.user_id, report).await? {
            Some(deployment) => reply(json!({ "deployment": deployment })),
            None => reply(json!({ "removed": true })),
        }
    }
}
