export const CREATED_PROJECTS_STATE_KEY = "cursorProjectCreator.projects";

export interface CreatedProject {
  name: string;
  path: string;
  createdAt: string;
  projectId: string;
  endpoint: string;
  organizationId: string;
}

export function upsertProject(projects: readonly CreatedProject[], project: CreatedProject): CreatedProject[] {
  return [project, ...projects.filter((item) => item.path !== project.path)];
}

export function removeProject(projects: readonly CreatedProject[], projectPath: string): CreatedProject[] {
  return projects.filter((item) => item.path !== projectPath);
}

export function isCreatedProject(value: unknown): value is CreatedProject {
  if (!value || typeof value !== "object") {
    return false;
  }
  const record = value as Partial<CreatedProject>;
  if (typeof record.name !== "string" || typeof record.path !== "string" || typeof record.createdAt !== "string") {
    return false;
  }
  record.projectId = typeof record.projectId === "string" ? record.projectId : "";
  record.endpoint = typeof record.endpoint === "string" ? record.endpoint : "";
  record.organizationId = typeof record.organizationId === "string" ? record.organizationId : "";
  return true;
}
