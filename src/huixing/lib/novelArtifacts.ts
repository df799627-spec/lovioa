export const SETTING_OUTLINE_PATH = 'outline/setting-outline.md';

const VOLUME_OUTLINE_PATH_RE = /^outline\/volume-\d{3}-\d{3}\.md$/;

export interface NovelArtifactPathLike {
  kind?: string;
  filePath?: string;
  file_path?: string;
}

export interface NovelArtifactProjectScopeLike extends NovelArtifactPathLike {
  projectId?: string;
  project_id?: string;
}

export function belongsToProject(
  file: NovelArtifactProjectScopeLike,
  projectId?: string,
): boolean {
  const expectedProjectId = String(projectId ?? '').trim();
  const ownerProjectId = String(file.projectId ?? file.project_id ?? '').trim();
  return Boolean(expectedProjectId) && ownerProjectId === expectedProjectId;
}

export function artifactPath(file: NovelArtifactPathLike): string {
  return String(file.filePath || file.file_path || '').replace(/^\/+/, '').trim();
}

export function isVolumeOutlineFile(file: NovelArtifactPathLike): boolean {
  return VOLUME_OUTLINE_PATH_RE.test(artifactPath(file));
}

export function isSettingOutlineFile(file: NovelArtifactPathLike): boolean {
  return artifactPath(file) === SETTING_OUTLINE_PATH;
}

export function isOutlineFile(file: NovelArtifactPathLike): boolean {
  return file.kind === 'outline' || isSettingOutlineFile(file) || isVolumeOutlineFile(file);
}

export function sortOutlineFiles<T extends NovelArtifactPathLike>(files: T[]): T[] {
  return [...files].sort((left, right) => {
    const leftPath = artifactPath(left);
    const rightPath = artifactPath(right);
    if (leftPath === SETTING_OUTLINE_PATH) return -1;
    if (rightPath === SETTING_OUTLINE_PATH) return 1;
    return leftPath.localeCompare(rightPath);
  });
}
