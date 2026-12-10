import type { ColorThemeId } from "./theme/palettes";

export type Language = "es" | "en";
export type ThemeMode = "dark" | "light" | "system";

export type ByokProviderKind =
  | "deepseek"
  | "openrouter"
  | "openai"
  | "anthropic"
  | "opencode"
  | "custom";

export interface ByokProvider {
  id: string;
  name: string;
  kind: ByokProviderKind;
  baseUrl?: string;
  model?: string;
  envVar: string;
}

export interface ByokProviderStatus extends ByokProvider {
  hasKey: boolean;
}

export interface ByokTestProvider {
  kind: ByokProviderKind;
  baseUrl?: string;
  model?: string;
}

export interface ByokTestResult {
  ok: boolean;
  status?: number;
  modelCount: number;
  error?: string;
}

export type SearchAiEffort = "none" | "low" | "high" | "max";
export type FountainFont = "mono" | "editor" | "courier";

export interface AppSettings {
  language: Language;
  theme: ThemeMode;
  colorTheme: ColorThemeId;
  fontSize: number;
  wordWrap: boolean;
  lineNumbers: boolean;
  fountainAutocomplete: boolean;
  fountainVisualMode: boolean;
  fountainColumnWidth: number;
  fountainFont: FountainFont;
  followActiveFile: boolean;
  showConfigFiles: boolean;
  showDeveloperOptions: boolean;
  gitDeveloperTerms: boolean;
  gitAuthorName: string;
  gitAuthorEmail: string;
  hiddenModels: string[];
  recentModels: string[];
  searchAiModel: string;
  searchAiEffort: SearchAiEffort;
  terminalCommand: string;
  byokProviders: ByokProvider[];
}

export interface FileTreeNode {
  name: string;
  /** Project-relative path using forward slashes */
  path: string;
  isDir: boolean;
  isConfig: boolean;
  children?: FileTreeNode[];
}

export interface OpenedFolder {
  rootPath: string;
  name: string;
  tree: FileTreeNode[];
}

export interface FolderPdfResult {
  kind: "markdown" | "fountain";
  /** Absolute paths of the generated PDFs. */
  outputs: string[];
}

export interface FolderPdfError {
  code: "empty" | "mixed" | "invalidPath" | "io";
  folder?: string;
  markdown: number;
  fountain: number;
  message: string;
}

export interface RecentProject {
  path: string;
  name: string;
  lastOpened: string;
}

export type TabViewMode = "edit" | "preview" | "diff";

export interface OpenTab {
  path: string;
  name: string;
  content: string;
  savedContent: string;
  preview: boolean;
  cursorLine: number;
  cursorCol: number;
  viewMode: TabViewMode;
  /** Set when the file changed on disk while this tab had unsaved edits. */
  externalChange?: boolean;
  /** Read-only live preview while the AI is writing this file. */
  livePreview?: boolean;
  /** True for a new, unsaved document that only gets a real path on save. */
  untitled?: boolean;
  /** Relative directory suggested by the Save dialog for an untitled tab. */
  defaultDir?: string;
}

export interface MenuUiState {
  language: Language;
  hasFolder: boolean;
  hasActiveTab: boolean;
  isMarkdown: boolean;
  isFountain: boolean;
  previewMode: boolean;
  sidebarVisible: boolean;
  wordWrap: boolean;
  lineNumbers: boolean;
  showDeveloperOptions: boolean;
}

export interface MenuCommand {
  id: string;
  path?: string;
}

export interface UpdateInfo {
  available: boolean;
  channel: "stable" | "beta";
  currentVersion: string;
  version?: string;
  notes?: string;
  date?: string;
}

export interface UpdateProgress {
  downloaded: number;
  total?: number | null;
}

export interface MigrationStatus {
  legacyAvailable: boolean;
  targetAvailable: boolean;
  migrated: boolean;
  markerPath: string;
}

export interface MigrationReport {
  source: string;
  target: string;
  copied: number;
  skipped: number;
  alreadyMigrated: boolean;
}

export interface KeychainMigrationReport {
  copied: number;
  skipped: number;
}

export interface SearchContextLine {
  line: number;
  text: string;
  isMatch: boolean;
}

export interface SearchMatch {
  path: string;
  line: number;
  column: number;
  snippet: string;
  context?: SearchContextLine[];
}

export interface TemplateInfo {
  id: string;
  name: string;
  description: string;
  source: "bundled" | "blank" | "user" | string;
  path?: string;
}

export interface CreatedProject {
  path: string;
  name: string;
  gitInitialized: boolean;
}

export interface FsChangeEvent {
  paths: string[];
}

export interface GitEngineStatus {
  major: number;
  minor: number;
  patch: number;
  raw: string;
  supported: boolean;
}

export interface GitStatusEntry {
  path: string;
  index: string;
  worktree: string;
}

export interface LineDiffHunk {
  kind: "added" | "modified" | "deleted";
  originalStart: number;
  originalEnd: number;
  currentStart: number;
  currentEnd: number;
}

export interface GitBlameLine {
  line: number;
  author: string;
  email: string;
  date: string;
  commit: string;
  summary: string;
}

export interface GitStatus {
  isRepository: boolean;
  branch: string | null;
  head: string | null;
  ahead: number;
  behind: number;
  entries: GitStatusEntry[];
}

export interface GitDiscardResult {
  deleted: boolean;
  status: GitStatus;
}

export interface GitFileChange {
  path: string;
  added: number;
  removed: number;
}

export interface GitCommitRef {
  name: string;
  current: boolean;
}

export interface GitCommit {
  id: string;
  author: string;
  email: string;
  date: string;
  subject: string;
  parents: string[];
  refs: GitCommitRef[];
}

export interface GitCommitFile {
  path: string;
  oldPath: string | null;
  status: string;
}

export interface GitBranch {
  name: string;
  id: string;
  current: boolean;
}

export interface GitRemote {
  name: string;
  url: string;
}

export interface GitHubUser {
  login: string;
}

export interface GitHubPermissions {
  admin: boolean;
  push: boolean;
  pull: boolean;
}

export interface GitHubRepository {
  fullName: string;
  name: string;
  defaultBranch: string;
  cloneUrl: string;
  htmlUrl: string;
  private: boolean;
  permissions: GitHubPermissions | null;
}

export interface GitHubBranch {
  name: string;
  sha: string;
  protected: boolean;
}

export interface GitHubPullRequest {
  number: number;
  state: "open" | "closed";
  merged: boolean;
  title: string;
  htmlUrl: string;
  headRef: string;
  baseRef: string;
}

export interface KitLocalized {
  name?: string | null;
  description?: string | null;
  aliases?: string[];
}

export interface KitAgent {
  id: string;
  name: string;
  description: string;
  path: string;
  aliases?: string[];
  i18n?: Record<string, KitLocalized>;
}

export interface KitCommand {
  id: string;
  name: string;
  description: string;
  agent: string | null;
  path: string;
  aliases?: string[];
  i18n?: Record<string, KitLocalized>;
}

export interface KitSkill {
  id: string;
  name: string;
  description: string;
  path: string;
  aliases?: string[];
  i18n?: Record<string, KitLocalized>;
}

export interface KitCatalog {
  agents: KitAgent[];
  commands: KitCommand[];
  skills: KitSkill[];
}

export interface SkillLocalized {
  name?: string;
  description?: string;
  aliases: string[];
}

export type SkillSource =
  | "app"
  | "opencode"
  | "claude"
  | "agents"
  | "kit"
  | "config";

export interface SkillInfo {
  id: string;
  name: string;
  description: string;
  aliases: string[];
  i18n: Record<string, SkillLocalized>;
  source: SkillSource;
  scope: "global" | "project";
  path: string;
  root: string;
  relativePath: string;
  format: "file" | "directory";
  valid: boolean;
  errors: string[];
  warnings: string[];
  autoinvoke: boolean;
  disableModelInvocation: boolean;
  files: string[];
  effective: boolean;
  overriddenBy: string | null;
}

export interface SkillCatalog {
  skills: SkillInfo[];
  warnings: string[];
}

/** A skill ready to be offered in the chat composer. */
export interface ChatSkill {
  id: string;
  name: string;
  description: string;
  aliases: string[];
  active: boolean;
}

export interface ChatSkillRef {
  id: string;
  name: string;
}

/** A narrative entity mentioned explicitly in a user message. */
export interface ChatEntityRef {
  key: string;
  slug: string;
  name: string;
  kind: string;
  path: string | null;
  sourceId: string | null;
  hasSheet: boolean;
  aliases?: string[];
  /** Bounded preview from the symbol index, used when the sheet is unavailable. */
  excerpt?: string;
}

export interface PromptMention {
  start: number;
  end: number;
  text: string;
}

/** A skill mentioned explicitly with `@skill-id` in a prompt. */
export interface PromptSkillAttachment {
  id: string;
  name: string;
  text: string;
  mention: PromptMention;
}

export interface SkillDocument {
  info: SkillInfo;
  frontmatter: string;
  body: string;
}

export interface SkillFileEdit {
  path: string;
  editable: boolean;
  content: string | null;
  size: number;
  error: string | null;
}

export interface SkillEditData {
  info: SkillInfo;
  body: string;
  files: SkillFileEdit[];
}

export interface SkillFileDraft {
  path: string;
  content: string;
}

export interface SkillDraft {
  id: string;
  name: string;
  description: string;
  aliases: string[];
  autoinvoke: boolean;
  disableModelInvocation: boolean;
  i18n: Record<string, SkillLocalized>;
  body: string;
  files: SkillFileDraft[];
  removedFiles: string[];
}

export interface SkillImportFile {
  path: string;
  size: number;
  binary: boolean;
  /** Script-like files are listed as a trust signal, never executed. */
  script: boolean;
}

export interface SkillImportPreview {
  source: string;
  sourceKind: "folder" | "zip";
  label: string;
  suggestedId: string;
  name: string;
  description: string;
  valid: boolean;
  errors: string[];
  warnings: string[];
  files: SkillImportFile[];
  totalBytes: number;
  hasBinary: boolean;
}

export type SkillImportStrategy = "skip" | "replace" | "rename";

export interface SkillImportRequest {
  source: string;
  scope: "global" | "project";
  id: string;
  strategy: SkillImportStrategy;
}

export interface SkillExportResult {
  path: string;
  files: number;
  bytes: number;
}

export type SkillAuditAction = "install" | "update" | "uninstall";

export interface SkillAuditEvent {
  timestamp: number;
  action: SkillAuditAction;
  scope: "global" | "project";
  id: string;
  source: string | null;
  files: number;
  bytes: number;
  result: "success" | "error";
  message: string | null;
}

export interface SkillActivationState {
  global: Record<string, boolean>;
  project: Record<string, boolean>;
  effective: Record<string, boolean>;
  hasProject: boolean;
}

export type SkillRuntimeStatus = "idle" | "restarting" | "pending" | "error";

export interface SkillRuntimeState {
  status: SkillRuntimeStatus;
  message: string;
}

export interface SkillValidation {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface OpenCodeSession {
  id: string;
  title: string;
  updated?: number | null;
  directory?: string | null;
  agent?: string | null;
  model?: string | null;
}

export interface OpenCodeTokens {
  input: number;
  output: number;
  reasoning: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface OpenCodeToolCall {
  id: string;
  name: string;
  status: "streaming" | "running" | "completed" | "error";
  input: unknown;
  output: string;
  error: string;
  executed: boolean;
  files: string[];
  /** Selected labels for each question of a `question` tool call. */
  answers?: string[][];
}

export type OpenCodeMessagePart =
  | { type: "text"; text: string }
  | { type: "tool"; tool: OpenCodeToolCall };

export interface OpenCodeSkillRef {
  id: string;
  name: string;
}

export interface OpenCodeChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  parts: OpenCodeMessagePart[];
  tokens?: OpenCodeTokens | null;
  model?: string | null;
  agent?: string | null;
  skills?: OpenCodeSkillRef[];
}

export interface PtyStartResult {
  id: string;
  command: string;
}

export interface PtyStatus {
  running: boolean;
  id: string | null;
  root: string | null;
  command: string | null;
}

export interface PtyOutputEvent {
  id: string;
  data: string;
}

export interface PtyExitEvent {
  id: string;
  code: number | null;
}

export interface OpenCodeModel {
  id: string;
  name: string;
  providerId: string;
  variants: string[];
}

export interface OpenCodePermission {
  id: string;
  sessionId: string;
  action: string;
  resources: string[];
  save: string[];
  message: string;
  toolId: string | null;
  status: "pending" | "allowed" | "rejected";
}

export interface OpenCodeFormOption {
  value: string;
  label: string;
  description?: string;
}

export interface OpenCodeFormField {
  key: string;
  type: "string" | "number" | "integer" | "boolean" | "multiselect" | "external";
  title?: string;
  description?: string;
  required?: boolean;
  hidden?: boolean;
  options?: OpenCodeFormOption[];
  custom?: boolean;
  placeholder?: string;
  default?: unknown;
}

export interface OpenCodeForm {
  id: string;
  sessionId: string;
  title: string;
  kind: string;
  toolId: string | null;
  messageId: string | null;
  fields: OpenCodeFormField[];
  status: "pending" | "answered" | "cancelled";
  answer?: Record<string, unknown> | null;
  message?: string | null;
}

export interface WelcomeTemplate {
  id: string;
  name: string;
  description: string;
  source?: string;
}

export interface WelcomeWorkspace {
  path: string;
  defaultDestination: string;
}

export interface WelcomeProjectRequest {
  name: string;
  templateId: string;
  brief: string;
}

export interface WorkspaceLayout {
  sessionWidth: number;
  chatVisible: boolean;
  editorVisible: boolean;
}

export interface ProjectWorkspaceState {
  openSessionIds: string[];
  activeSessionId: string | null;
  layout: WorkspaceLayout;
  inlineBlame: boolean;
}

export interface OpenCodeStatus {
  binaryFound: boolean;
  running: boolean;
  sessionId: string | null;
  root: string | null;
}

export interface OpenCodeEvent {
  type: string;
  data?: Record<string, unknown>;
  [key: string]: unknown;
}
