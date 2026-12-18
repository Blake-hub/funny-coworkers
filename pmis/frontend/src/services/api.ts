// Default to relative path /api, proxied to backend by Next.js rewrites (container-friendly)
// For local dev, no need to set NEXT_PUBLIC_API_URL; rewrites proxy to http://localhost:8080
// To connect directly to backend (e.g. SSR or special cases), set NEXT_PUBLIC_API_URL=http://host:8080/api
const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || '/api';

export class ApiError extends Error {
  status: number;
  data: unknown;

  constructor(message: string, status: number, data: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export type ConflictResolution = 'ADD_TEAM_TO_PROJECT' | 'DETACH_PROJECT' | 'MOVE_TO_PROJECT_TEAM';

export interface TeamProjectConflictData {
  code: 'TEAM_PROJECT_CONFLICT';
  projectTeamIds: number[];
  allowedActions: ConflictResolution[];
}

export function isTeamProjectConflict(
  error: unknown
): error is ApiError & { data: TeamProjectConflictData } {
  if (!(error instanceof ApiError) || error.status !== 409 || !error.data) {
    return false;
  }
  return (error.data as { code?: string }).code === 'TEAM_PROJECT_CONFLICT';
}

interface LoginData {
  email: string;
  password: string;
}

interface TokenResponse {
  token: string;
  tokenType: string;
  expiresIn: number;
}

export interface UserResponse {
  id: number;
  email: string;
  name: string;
  role: string;
  organizationId?: number;
  departmentId?: number;
}

interface AuthResponse {
  user: UserResponse;
  token: TokenResponse;
}

let isRefreshing = false;
let refreshPromise: Promise<string | null> | null = null;

async function refreshToken(): Promise<string | null> {
  if (isRefreshing && refreshPromise) {
    return refreshPromise;
  }

  isRefreshing = true;
  refreshPromise = new Promise(async (resolve) => {
    try {
      const response = await fetch(`${API_BASE_URL}/users/refresh`, {
        method: 'POST',
        credentials: 'include',
      });

      if (response.ok) {
        const data = await response.json();
        const newToken = data.token?.token;
        if (newToken) {
          localStorage.setItem('pmis-token', newToken);
          setCookie('pmis-token', newToken);
          resolve(newToken);
        } else {
          resolve(null);
        }
      } else {
        resolve(null);
      }
    } catch (error) {
      console.error('Failed to refresh token:', error);
      resolve(null);
    } finally {
      isRefreshing = false;
      refreshPromise = null;
    }
  });

  return refreshPromise;
}

export async function fetchApi<T>(endpoint: string, options: RequestInit = {}, token?: string, retryCount: number = 0): Promise<T> {
  const url = `${API_BASE_URL}${endpoint}`;

  const defaultHeaders: Record<string, string> = {};

  if (options.body) {
    defaultHeaders['Content-Type'] = 'application/json';
  }

  if (token) {
    defaultHeaders['Authorization'] = `Bearer ${token}`;
  } else {
    const authToken = getAuthToken();
    if (authToken) {
      defaultHeaders['Authorization'] = `Bearer ${authToken}`;
      console.debug(`Sending request to ${endpoint} with auth token (length: ${authToken.length})`);
    } else {
      console.warn(`No auth token found for request: ${endpoint}`);
    }
  }

  let userHeaders: Record<string, string> = {};
  if (options.headers) {
    if (options.headers instanceof Headers) {
      options.headers.forEach((value, key) => {
        userHeaders[key] = value;
      });
    } else {
      userHeaders = options.headers as Record<string, string>;
    }
  }

  const headers = {
    ...defaultHeaders,
    ...userHeaders,
  };

  const config: RequestInit = {
    ...options,
    headers,
    credentials: 'include',
  };

  try {
    const response = await fetch(url, config);

    if (!response.ok) {
      let errorData: unknown = null;
      try {
        errorData = await response.json();
      } catch (e) {
        errorData = null;
      }

      const payload = errorData as { message?: string; error?: string } | null;
      const errorMessage = payload?.message || payload?.error || null;

      if (response.status === 400) {
        throw new ApiError(errorMessage || 'Invalid input data', response.status, errorData);
      } else if (response.status === 401) {
        throw new ApiError(errorMessage || 'Unauthorized access', response.status, errorData);
      } else if (response.status === 403) {
        throw new ApiError(errorMessage || 'Access denied: You don\'t have permission to perform this action', response.status, errorData);
      } else if (response.status === 409) {
        throw new ApiError(errorMessage || 'Resource already exists', response.status, errorData);
      }

      throw new ApiError(errorMessage || `API error: ${response.status} ${response.statusText}`, response.status, errorData);
    }

    if (response.status === 204) {
      return {} as T;
    }

    // Handle empty response body (e.g. ResponseEntity.ok().build() returns 200 with empty body)
    const text = await response.text();
    return text ? (JSON.parse(text) as T) : ({} as T);
  } catch (error) {
    console.error('API request failed:', error);
    if (error instanceof Error) {
      if (error.message.includes('Failed to fetch') ||
          error.message.includes('ERR_CONNECTION') ||
          error.message.includes('ETIMEDOUT')) {
        throw new Error('Could not connect to server. Please check if the backend server is running.');
      }
    }
    throw error;
  }
}

function getAuthToken(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const cookieToken = getCookie('pmis-token');
  const localStorageToken = localStorage.getItem('pmis-token');
  
  if (!cookieToken && !localStorageToken) {
    console.warn('No auth token found in cookies or localStorage');
  }
  
  return cookieToken || localStorageToken;
}

function setCookie(name: string, value: string, days: number = 1) {
  if (typeof window === 'undefined') return;

  const date = new Date();
  date.setTime(date.getTime() + (days * 24 * 60 * 60 * 1000));
  const expires = `expires=${date.toUTCString()}`;
  document.cookie = `${name}=${value};${expires};path=/;SameSite=Strict`;
}

function getCookie(name: string): string | null {
  if (typeof window === 'undefined') return null;
  
  const value = `; ${document.cookie}`;
  const parts = value.split(`; ${name}=`);
  if (parts.length === 2) return parts.pop()?.split(';').shift() || null;
  return null;
}

export const authApi = {
  login: async (credentials: LoginData): Promise<AuthResponse> => {
    return fetchApi<AuthResponse>('/users/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
  },
};

export interface UserPreferencesResponse {
  lastTeamId: number | null;
}

export const userApi = {
  getAllUsers: async (): Promise<UserResponse[]> => {
    return fetchApi<UserResponse[]>('/users');
  },

  getUserById: async (id: number): Promise<UserResponse> => {
    return fetchApi<UserResponse>(`/users/${id}`);
  },

  getMyPreferences: async (): Promise<UserPreferencesResponse> => {
    return fetchApi<UserPreferencesResponse>('/users/me/preferences');
  },

  updateLastTeam: async (teamId: number): Promise<UserPreferencesResponse> => {
    return fetchApi<UserPreferencesResponse>('/users/me/preferences/last-team', {
      method: 'PUT',
      body: JSON.stringify({ teamId }),
    });
  },

  createUser: async (userData: { 
    email: string; 
    password: string; 
    name: string; 
    role: string; 
    organizationId?: number;
    departmentId?: number;
  }): Promise<UserResponse> => {
    return fetchApi<UserResponse>('/users', {
      method: 'POST',
      body: JSON.stringify(userData),
    });
  },

  batchImportUsers: async (emails: string[], organizationId?: number): Promise<{ created: UserResponse[]; totalRequested: number; totalCreated: number; skipped: number }> => {
    return fetchApi('/users/batch', {
      method: 'POST',
      body: JSON.stringify({ emails, organizationId }),
    });
  },

  updateUser: async (id: number, userData: { 
    email?: string; 
    password?: string; 
    name?: string; 
    role?: string; 
    organizationId?: number;
    departmentId?: number;
  }): Promise<UserResponse> => {
    return fetchApi<UserResponse>(`/users/${id}`, {
      method: 'PUT',
      body: JSON.stringify(userData),
    });
  },

  deleteUser: async (id: number): Promise<void> => {
    return fetchApi<void>(`/users/${id}`, {
      method: 'DELETE',
    });
  },

  changePassword: async (id: number, currentPassword: string, newPassword: string): Promise<void> => {
    return fetchApi<void>(`/users/${id}/change-password`, {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },
};

export interface TeamResponse {
  id: number;
  identifier: string;
  name: string;
  description: string;
  memberCount: number;
  leadName: string;
  ownerName: string;
  ownerId: number;
}

export const teamApi = {
  getAllTeams: async (): Promise<TeamResponse[]> => {
    return fetchApi<TeamResponse[]>('/teams');
  },

  getTeamById: async (id: number): Promise<TeamResponse> => {
    return fetchApi<TeamResponse>(`/teams/${id}`);
  },

  getTeamByIdentifier: async (identifier: string): Promise<TeamResponse> => {
    return fetchApi<TeamResponse>(`/teams/identifier/${identifier}`);
  },

  createTeam: async (teamData: { identifier: string; name: string; description: string; memberCount: number; leadName: string; ownerId?: number }): Promise<TeamResponse> => {
    return fetchApi<TeamResponse>('/teams', {
      method: 'POST',
      body: JSON.stringify(teamData),
    });
  },

  updateTeam: async (id: number, teamData: { identifier?: string; name?: string; description?: string; memberCount?: number; leadName?: string }): Promise<TeamResponse> => {
    return fetchApi<TeamResponse>(`/teams/${id}`, {
      method: 'PUT',
      body: JSON.stringify(teamData),
    });
  },

  deleteTeam: async (id: number): Promise<void> => {
    return fetchApi<void>(`/teams/${id}`, {
      method: 'DELETE',
    });
  },

  getTeamMembers: async (teamId: number): Promise<UserResponse[]> => {
    return fetchApi<UserResponse[]>(`/teams/${teamId}/members`);
  },

  getTeamsForUser: async (userId: number): Promise<TeamResponse[]> => {
    return fetchApi<TeamResponse[]>(`/teams/user/${userId}`);
  },

  getUserRoleInTeam: async (teamId: number, userId: number): Promise<string> => {
    return fetchApi<string>(`/teams/${teamId}/user/${userId}/role`);
  },

  addTeamMember: async (teamId: number, userId: number, role: string): Promise<void> => {
    return fetchApi<void>(`/teams/${teamId}/members`, {
      method: 'POST',
      body: JSON.stringify({ userId, role }),
    });
  },

  removeTeamMember: async (teamId: number, userId: number): Promise<void> => {
    return fetchApi<void>(`/teams/${teamId}/members/${userId}`, {
      method: 'DELETE',
    });
  },

  updateTeamMemberRole: async (teamId: number, userId: number, role: string): Promise<void> => {
    return fetchApi<void>(`/teams/${teamId}/members/${userId}/role`, {
      method: 'PUT',
      body: JSON.stringify({ role }),
    });
  },

  transferOwnership: async (teamId: number, newOwnerId: number): Promise<TeamResponse> => {
    return fetchApi<TeamResponse>(`/teams/${teamId}/owner`, {
      method: 'PUT',
      body: JSON.stringify({ newOwnerId }),
    });
  },
};

export interface MilestoneResponse {
  id: number;
  projectId: number;
  name: string;
  description: string;
  dueDate: string | null;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LabelResponse {
  id: number;
  name: string;
  color: string;
  description: string;
  createdAt: string;
}

export interface ProjectResponse {
  id: number;
  name: string;
  summary: string;
  description: string;
  status: number;
  statusLabel: string;
  priority: number;
  priorityLabel: string;
  leaderId: number;
  leaderName: string;
  createdBy?: number | null;
  startDate: string | null;
  endDate: string | null;
  progress: number;
  memberCount: number;
  issueCount: number;
  openIssues: number;
  teamIds: number[];
  primaryTeamId: number | null;
  labels: LabelResponse[];
  milestones: MilestoneResponse[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateProjectRequest {
  name: string;
  summary: string;
  description: string;
  status: number;
  priority: number;
  leaderId: number;
  teamId?: number;
  teamIds?: number[];
  primaryTeamId?: number;
  memberIds?: number[];
  startDate?: string;
  endDate?: string;
  labels?: Array<{ id?: number; name?: string; color?: string }>;
  milestones?: Array<{ name: string; description?: string; dueDate?: string }>;
}

export const projectApi = {
  getAllProjects: async (): Promise<ProjectResponse[]> => {
    return fetchApi<ProjectResponse[]>('/projects');
  },

  /** Personal scope: projects I lead, created, or am a member of. */
  getMyProjects: async (): Promise<ProjectResponse[]> => {
    return fetchApi<ProjectResponse[]>('/projects?scope=mine');
  },

  /** Projects visible to me through the teams I belong to / own. */
  getAccessibleProjects: async (): Promise<ProjectResponse[]> => {
    return fetchApi<ProjectResponse[]>('/projects/accessible');
  },

  getProjectsByTeam: async (teamId: number): Promise<ProjectResponse[]> => {
    return fetchApi<ProjectResponse[]>(`/projects?scope=team&teamId=${teamId}`);
  },

  getProjectById: async (id: number): Promise<ProjectResponse> => {
    return fetchApi<ProjectResponse>(`/projects/${id}`);
  },

  getProjectTeams: async (projectId: number): Promise<TeamResponse[]> => {
    return fetchApi<TeamResponse[]>(`/projects/${projectId}/teams`);
  },

  addProjectTeam: async (projectId: number, teamId: number, makePrimary?: boolean): Promise<ProjectResponse> => {
    return fetchApi<ProjectResponse>(`/projects/${projectId}/teams`, {
      method: 'POST',
      body: JSON.stringify({ teamId, makePrimary }),
    });
  },

  removeProjectTeam: async (projectId: number, teamId: number): Promise<void> => {
    return fetchApi<void>(`/projects/${projectId}/teams/${teamId}`, {
      method: 'DELETE',
    });
  },

  setPrimaryTeam: async (projectId: number, teamId: number): Promise<ProjectResponse> => {
    return fetchApi<ProjectResponse>(`/projects/${projectId}/primary-team`, {
      method: 'PUT',
      body: JSON.stringify({ teamId }),
    });
  },

  createProject: async (projectData: CreateProjectRequest): Promise<ProjectResponse> => {
    return fetchApi<ProjectResponse>('/projects', {
      method: 'POST',
      body: JSON.stringify(projectData),
    });
  },

  updateProject: async (id: number, projectData: { name?: string; summary?: string; description?: string; status?: number; priority?: number; leaderId?: number; startDate?: string; endDate?: string; progress?: number }): Promise<ProjectResponse> => {
    return fetchApi<ProjectResponse>(`/projects/${id}`, {
      method: 'PUT',
      body: JSON.stringify(projectData),
    });
  },

  deleteProject: async (id: number): Promise<void> => {
    return fetchApi<void>(`/projects/${id}`, {
      method: 'DELETE',
    });
  },

  addMember: async (projectId: number, userId: number): Promise<void> => {
    return fetchApi<void>(`/projects/${projectId}/members?userId=${userId}`, {
      method: 'POST',
    });
  },

  removeMember: async (projectId: number, userId: number): Promise<void> => {
    return fetchApi<void>(`/projects/${projectId}/members/${userId}`, {
      method: 'DELETE',
    });
  },

  assignLabel: async (projectId: number, labelId: number): Promise<void> => {
    return fetchApi<void>(`/projects/${projectId}/labels/${labelId}`, {
      method: 'POST',
    });
  },

  removeLabel: async (projectId: number, labelId: number): Promise<void> => {
    return fetchApi<void>(`/projects/${projectId}/labels/${labelId}`, {
      method: 'DELETE',
    });
  },

  updateLabels: async (projectId: number, labelIds: number[]): Promise<void> => {
    return fetchApi<void>(`/projects/${projectId}/labels`, {
      method: 'PUT',
      body: JSON.stringify({ labelIds }),
    });
  },
};

export const milestoneApi = {
  getMilestones: async (projectId: number): Promise<MilestoneResponse[]> => {
    return fetchApi<MilestoneResponse[]>(`/projects/${projectId}/milestones`);
  },

  getMilestoneById: async (projectId: number, milestoneId: number): Promise<MilestoneResponse> => {
    return fetchApi<MilestoneResponse>(`/projects/${projectId}/milestones/${milestoneId}`);
  },

  createMilestone: async (projectId: number, milestoneData: { name: string; description?: string; dueDate?: string }): Promise<MilestoneResponse> => {
    return fetchApi<MilestoneResponse>(`/projects/${projectId}/milestones`, {
      method: 'POST',
      body: JSON.stringify(milestoneData),
    });
  },

  updateMilestone: async (projectId: number, milestoneId: number, milestoneData: { name: string; description?: string; dueDate?: string }): Promise<MilestoneResponse> => {
    return fetchApi<MilestoneResponse>(`/projects/${projectId}/milestones/${milestoneId}`, {
      method: 'PUT',
      body: JSON.stringify(milestoneData),
    });
  },

  deleteMilestone: async (projectId: number, milestoneId: number): Promise<void> => {
    return fetchApi<void>(`/projects/${projectId}/milestones/${milestoneId}`, {
      method: 'DELETE',
    });
  },

  completeMilestone: async (projectId: number, milestoneId: number): Promise<MilestoneResponse> => {
    return fetchApi<MilestoneResponse>(`/projects/${projectId}/milestones/${milestoneId}/complete`, {
      method: 'PUT',
    });
  },
};

export const labelApi = {
  getAllLabels: async (): Promise<LabelResponse[]> => {
    return fetchApi<LabelResponse[]>('/labels');
  },

  getLabelById: async (id: number): Promise<LabelResponse> => {
    return fetchApi<LabelResponse>(`/labels/${id}`);
  },

  createLabel: async (labelData: { name: string; color?: string; description?: string }): Promise<LabelResponse> => {
    return fetchApi<LabelResponse>('/labels', {
      method: 'POST',
      body: JSON.stringify(labelData),
    });
  },

  updateLabel: async (id: number, labelData: { name: string; color?: string; description?: string }): Promise<LabelResponse> => {
    return fetchApi<LabelResponse>(`/labels/${id}`, {
      method: 'PUT',
      body: JSON.stringify(labelData),
    });
  },

  deleteLabel: async (id: number): Promise<void> => {
    return fetchApi<void>(`/labels/${id}`, {
      method: 'DELETE',
    });
  },

  assignLabelToProject: async (projectId: number, labelId: number): Promise<void> => {
    return fetchApi<void>(`/labels/${labelId}/projects/${projectId}`, {
      method: 'POST',
    });
  },

  removeLabelFromProject: async (projectId: number, labelId: number): Promise<void> => {
    return fetchApi<void>(`/labels/${labelId}/projects/${projectId}`, {
      method: 'DELETE',
    });
  },
};

export interface IssueResponse {
  id: number;
  projectId: number | null;
  teamId: number | null;
  teamIdentifier: string | null;
  teamIssueNumber: number | null;
  title: string;
  description: string | null;
  statusId: number;
  sortOrder: number;
  assigneeId: number | null;
  assigneeName: string | null;
  reporterId: number | null;
  reporterName: string | null;
  priorityId: number | null;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IssueStatusResponse {
  id: number;
  name: string;
  color: string;
  displayOrder: number;
  isActive: boolean;
}

export interface IssueCommentResponse {
  id: number;
  issueId: number;
  userId: number;
  userName: string | null;
  content: string;
  mentionIds: number[];
  createdAt: string;
}

export interface IssueReactionResponse {
  id: number;
  issueId: number;
  emoji: string;
  userId: number;
  userName: string | null;
  createdAt: string;
}

export interface IssueLinkResponse {
  id: number;
  issueId: number;
  issueKey: string | null;
  issueTitle: string | null;
  issueStatusId: number | null;
  relationType: string;
  outgoing: boolean;
  createdBy: number | null;
  createdAt: string;
}

export interface IssueAttachmentResponse {
  id: number;
  issueId: number;
  fileName: string;
  fileType: string | null;
  uploadedBy: number;
  uploadedByName: string | null;
  uploadedAt: string;
}

export interface IssueFollowStatus {
  following: boolean;
  followerCount: number;
}

export type HistoryEntityType = 'ISSUE' | 'PROJECT' | 'WIKI_PAGE';

export interface ChangeLogResponse {
  id: number;
  entityType: HistoryEntityType;
  entityId: number;
  action: 'CREATE' | 'UPDATE' | 'DELETE' | 'PUBLISH';
  fieldName: string | null;
  oldValue: string | null;
  newValue: string | null;
  oldDisplay: string | null;
  newDisplay: string | null;
  versionId: number | null;
  userId: number | null;
  userName: string | null;
  changedAt: string;
}

export interface HistoryPageResponse {
  items: ChangeLogResponse[];
  nextCursor: number | null;
  hasMore: boolean;
}

export interface ContentVersionResponse {
  id: number;
  entityType: HistoryEntityType;
  entityId: number;
  contentHtml: string | null;
  contentJson: string | null;
  createdBy: number | null;
  createdByName: string | null;
  createdAt: string;
}

export interface CreateIssueRequest {
  projectId?: number;
  teamId?: number;
  title: string;
  description?: string;
  statusId?: number;
  assigneeId?: number;
  reporterId?: number;
  priorityId?: number;
  dueDate?: string | null;
  conflictResolution?: ConflictResolution;
}

export interface UpdateIssueRequest {
  title?: string;
  description?: string;
  statusId?: number;
  assigneeId?: number;
  priorityId?: number;
  projectId?: number;
  teamId?: number;
  dueDate?: string | null;
  clearDueDate?: boolean;
  conflictResolution?: ConflictResolution;
}

async function fetchMultipart<T>(endpoint: string, formData: FormData, method: string = 'POST'): Promise<T> {
  const url = `${API_BASE_URL}${endpoint}`;
  const token = typeof window !== 'undefined' ? getAuthToken() : null;
  const response = await fetch(url, {
    method,
    body: formData,
    headers: token ? { 'Authorization': `Bearer ${token}` } : {},
    credentials: 'include',
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || errorData.error || `Request failed: ${response.status}`);
  }
  const text = await response.text();
  return text ? (JSON.parse(text) as T) : ({} as T);
}

export const issueApi = {
  getAllIssues: async (projectId?: number): Promise<IssueResponse[]> => {
    const endpoint = projectId ? `/issues?projectId=${projectId}` : '/issues';
    return fetchApi<IssueResponse[]>(endpoint);
  },

  getMyIssues: async (): Promise<IssueResponse[]> => {
    return fetchApi<IssueResponse[]>('/issues?scope=mine');
  },

  getIssuesByTeam: async (teamId: number): Promise<IssueResponse[]> => {
    return fetchApi<IssueResponse[]>(`/issues?teamId=${teamId}`);
  },

  getIssueById: async (id: number): Promise<IssueResponse> => {
    return fetchApi<IssueResponse>(`/issues/${id}`);
  },

  getIssueComments: async (id: number): Promise<IssueCommentResponse[]> => {
    return fetchApi<IssueCommentResponse[]>(`/issues/${id}/comments`);
  },

  createIssueComment: async (id: number, content: string): Promise<IssueCommentResponse> => {
    return fetchApi<IssueCommentResponse>(`/issues/${id}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    });
  },

  updateIssueComment: async (id: number, commentId: number, content: string): Promise<IssueCommentResponse> => {
    return fetchApi<IssueCommentResponse>(`/issues/${id}/comments/${commentId}`, {
      method: 'PUT',
      body: JSON.stringify({ content }),
    });
  },

  deleteIssueComment: async (id: number, commentId: number): Promise<void> => {
    return fetchApi<void>(`/issues/${id}/comments/${commentId}`, {
      method: 'DELETE',
    });
  },

  getIssueAttachments: async (id: number): Promise<IssueAttachmentResponse[]> => {
    return fetchApi<IssueAttachmentResponse[]>(`/issues/${id}/attachments`);
  },

  uploadIssueAttachment: async (id: number, file: File): Promise<IssueAttachmentResponse> => {
    const formData = new FormData();
    formData.append('file', file);
    return fetchMultipart<IssueAttachmentResponse>(`/issues/${id}/attachments`, formData);
  },

  deleteIssueAttachment: async (id: number, attachmentId: number): Promise<void> => {
    return fetchApi<void>(`/issues/${id}/attachments/${attachmentId}`, {
      method: 'DELETE',
    });
  },

  downloadIssueAttachment: async (id: number, attachmentId: number, fileName: string): Promise<void> => {
    const token = typeof window !== 'undefined' ? getAuthToken() : null;
    const response = await fetch(`${API_BASE_URL}/issues/${id}/attachments/${attachmentId}/download`, {
      headers: token ? { 'Authorization': `Bearer ${token}` } : {},
      credentials: 'include',
    });
    if (!response.ok) {
      throw new Error(`Download failed: ${response.status}`);
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  },

  getIssueLinks: async (id: number): Promise<IssueLinkResponse[]> => {
    return fetchApi<IssueLinkResponse[]>(`/issues/${id}/links`);
  },

  createIssueLink: async (id: number, targetIssueId: number, relationType: string): Promise<IssueLinkResponse> => {
    return fetchApi<IssueLinkResponse>(`/issues/${id}/links`, {
      method: 'POST',
      body: JSON.stringify({ targetIssueId, relationType }),
    });
  },

  deleteIssueLink: async (id: number, linkId: number): Promise<void> => {
    return fetchApi<void>(`/issues/${id}/links/${linkId}`, { method: 'DELETE' });
  },

  getIssueReactions: async (id: number): Promise<IssueReactionResponse[]> => {
    return fetchApi<IssueReactionResponse[]>(`/issues/${id}/reactions`);
  },

  toggleIssueReaction: async (id: number, emoji: string): Promise<IssueReactionResponse[]> => {
    return fetchApi<IssueReactionResponse[]>(`/issues/${id}/reactions`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
  },

  getIssueFollowStatus: async (id: number): Promise<IssueFollowStatus> => {
    return fetchApi<IssueFollowStatus>(`/issues/${id}/follow`);
  },

  followIssue: async (id: number): Promise<IssueFollowStatus> => {
    return fetchApi<IssueFollowStatus>(`/issues/${id}/follow`, { method: 'POST' });
  },

  unfollowIssue: async (id: number): Promise<IssueFollowStatus> => {
    return fetchApi<IssueFollowStatus>(`/issues/${id}/follow`, { method: 'DELETE' });
  },

  createIssue: async (issueData: CreateIssueRequest): Promise<IssueResponse> => {
    return fetchApi<IssueResponse>('/issues', {
      method: 'POST',
      body: JSON.stringify(issueData),
    });
  },

  updateIssue: async (id: number, issueData: UpdateIssueRequest): Promise<IssueResponse> => {
    return fetchApi<IssueResponse>(`/issues/${id}`, {
      method: 'PUT',
      body: JSON.stringify(issueData),
    });
  },

  deleteIssue: async (id: number): Promise<void> => {
    return fetchApi<void>(`/issues/${id}`, {
      method: 'DELETE',
    });
  },

  updateIssueStatus: async (id: number, statusId: number, sortOrder?: number): Promise<IssueResponse> => {
    const requestBody: { statusId: number; sortOrder?: number } = { statusId };
    if (sortOrder !== undefined) {
      requestBody.sortOrder = sortOrder;
    }
    return fetchApi<IssueResponse>(`/issues/${id}/status`, {
      method: 'PUT',
      body: JSON.stringify(requestBody),
    });
  },

  updateIssueSortOrder: async (id: number, sortOrder: number): Promise<IssueResponse> => {
    return fetchApi<IssueResponse>(`/issues/${id}/order`, {
      method: 'PUT',
      body: JSON.stringify({ sortOrder }),
    });
  },

  getIssueLabels: async (id: number): Promise<LabelResponse[]> => {
    return fetchApi<LabelResponse[]>(`/issues/${id}/labels`);
  },

  addIssueLabel: async (id: number, labelId: number): Promise<void> => {
    return fetchApi<void>(`/issues/${id}/labels/${labelId}`, {
      method: 'POST',
    });
  },

  removeIssueLabel: async (id: number, labelId: number): Promise<void> => {
    return fetchApi<void>(`/issues/${id}/labels/${labelId}`, {
      method: 'DELETE',
    });
  },
};

export const historyApi = {
  getHistory: async (
    entityType: HistoryEntityType,
    entityId: number,
    cursor?: number | null,
    size: number = 20
  ): Promise<HistoryPageResponse> => {
    const params = new URLSearchParams({ size: String(size) });
    if (cursor) {
      params.set('cursor', String(cursor));
    }
    return fetchApi<HistoryPageResponse>(`/history/${entityType}/${entityId}?${params.toString()}`);
  },

  getVersion: async (versionId: number): Promise<ContentVersionResponse> => {
    return fetchApi<ContentVersionResponse>(`/history/versions/${versionId}`);
  },
};

export const issueStatusApi = {
  getAllStatuses: async (): Promise<IssueStatusResponse[]> => {
    return fetchApi<IssueStatusResponse[]>('/issue-statuses');
  },

  getActiveStatuses: async (): Promise<IssueStatusResponse[]> => {
    return fetchApi<IssueStatusResponse[]>('/issue-statuses/active');
  },

  createStatus: async (statusData: { name: string; color?: string; displayOrder?: number; isActive?: boolean }): Promise<IssueStatusResponse> => {
    return fetchApi<IssueStatusResponse>('/issue-statuses', {
      method: 'POST',
      body: JSON.stringify(statusData),
    });
  },

  updateStatus: async (id: number, statusData: { name?: string; color?: string; displayOrder?: number; isActive?: boolean }): Promise<IssueStatusResponse> => {
    return fetchApi<IssueStatusResponse>(`/issue-statuses/${id}`, {
      method: 'PUT',
      body: JSON.stringify(statusData),
    });
  },

  deleteStatus: async (id: number): Promise<void> => {
    return fetchApi<void>(`/issue-statuses/${id}`, {
      method: 'DELETE',
    });
  },

  reorderStatuses: async (statusIds: number[]): Promise<void> => {
    return fetchApi<void>('/issue-statuses/order', {
      method: 'PUT',
      body: JSON.stringify({ statusIds }),
    });
  },
};

export interface OrganizationResponse {
  id: number;
  name: string;
  description: string;
  website: string;
  logoUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface DepartmentResponse {
  id: number;
  organizationId: number;
  name: string;
  description: string;
  parentDepartmentId: number | null;
  parentDepartmentName: string | null;
  leadUserId: number | null;
  leadUserName: string | null;
  createdAt: string;
  updatedAt: string;
}

export const organizationApi = {
  getOrganization: async (id: number): Promise<OrganizationResponse> => {
    return fetchApi<OrganizationResponse>(`/organizations/${id}`);
  },

  updateOrganization: async (id: number, orgData: { name?: string; description?: string; website?: string; logoUrl?: string }): Promise<OrganizationResponse> => {
    return fetchApi<OrganizationResponse>(`/organizations/${id}`, {
      method: 'PUT',
      body: JSON.stringify(orgData),
    });
  },

  getDepartments: async (organizationId: number): Promise<DepartmentResponse[]> => {
    return fetchApi<DepartmentResponse[]>(`/organizations/${organizationId}/departments`);
  },

  createDepartment: async (organizationId: number, departmentData: { name: string; description: string; parentDepartmentId?: number; leadUserId?: number }): Promise<DepartmentResponse> => {
    return fetchApi<DepartmentResponse>(`/organizations/${organizationId}/departments`, {
      method: 'POST',
      body: JSON.stringify(departmentData),
    });
  },

  updateDepartment: async (id: number, departmentData: { name?: string; description?: string; parentDepartmentId?: number; leadUserId?: number }): Promise<DepartmentResponse> => {
    return fetchApi<DepartmentResponse>(`/organizations/departments/${id}`, {
      method: 'PUT',
      body: JSON.stringify(departmentData),
    });
  },

  deleteDepartment: async (id: number): Promise<void> => {
    return fetchApi<void>(`/organizations/departments/${id}`, {
      method: 'DELETE',
    });
  },

  getEmployees: async (organizationId: number): Promise<UserResponse[]> => {
    return fetchApi<UserResponse[]>(`/organizations/${organizationId}/employees`);
  },
};

export interface WikiPageResponse {
  id: number;
  title: string;
  contentHtml: string | null;
  contentJson: string | null;
  parentPageId: number | null;
  isPublished: boolean;
  visibility?: 'PUBLIC' | 'TEAM' | 'PRIVATE' | string;
  folderId?: number | null;
  createdBy: number | null;
  createdByName: string | null;
  lastModifiedBy: number | null;
  lastModifiedByName: string | null;
  lastModifiedAt: string;
  /** Whether the requesting user may edit this page (computed server-side). */
  canEdit?: boolean;
}

export interface CreateWikiPageRequest {
  title: string;
  contentHtml?: string;
  contentJson?: string;
  parentPageId?: number;
  isPublished?: boolean;
  visibility?: 'PUBLIC' | 'TEAM' | 'PRIVATE' | string;
  teamId?: number;
  folderId?: number;
}

export interface UpdateWikiPageRequest {
  title?: string;
  contentHtml?: string;
  contentJson?: string;
  parentPageId?: number;
  isPublished?: boolean;
  visibility?: 'PUBLIC' | 'TEAM' | 'PRIVATE' | string;
  teamId?: number;
  folderId?: number;
}

export interface WikiSearchResult {
  id: number;
  title: string;
  snippet: string;
  matchField: string; // "TITLE" or "CONTENT"
  score: number;
  updatedAt: string;
  updatedByName: string;
  /** Whether the requesting user may edit this page (computed server-side). */
  canEdit?: boolean;
}

export interface WikiSearchResponse {
  results: WikiSearchResult[];
  totalCount: number;
}

export interface WikiFolderResponse {
  id: number;
  name: string;
  parentFolderId: number | null;
  visibility: 'PUBLIC' | 'TEAM' | 'PRIVATE' | string;
  teamId: number | null;
  teamName: string | null;
  createdBy: number | null;
  createdByName: string | null;
  createdAt: string;
  pageCount: number;
  children?: WikiFolderResponse[] | null;
}

export interface CreateWikiFolderRequest {
  name: string;
  parentFolderId?: number;
  visibility?: 'PUBLIC' | 'TEAM' | 'PRIVATE' | string;
  teamId?: number;
}

export interface UpdateWikiFolderRequest {
  name?: string;
  parentFolderId?: number | null;
  visibility?: 'PUBLIC' | 'TEAM' | 'PRIVATE' | string;
  teamId?: number | null;
}

export interface ImageUploadResponse {
  url: string;
  filename: string;
  originalFilename: string;
}

export interface WikiCommentResponse {
  id: number;
  wikiPageId: number;
  userId: number;
  userName: string;
  content: string;
  createdAt: string;
}

export const wikiApi = {
  getAllPages: async (folderId?: number | null): Promise<WikiPageResponse[]> => {
    const qs = folderId != null ? `?folderId=${folderId}` : '';
    return fetchApi<WikiPageResponse[]>(`/wiki/pages${qs}`);
  },

  getPageById: async (id: number): Promise<WikiPageResponse> => {
    return fetchApi<WikiPageResponse>(`/wiki/pages/${id}`);
  },

  getPageHtml: async (id: number): Promise<{ contentHtml: string }> => {
    return fetchApi<{ contentHtml: string }>(`/wiki/pages/${id}/html`);
  },

  createPage: async (pageData: CreateWikiPageRequest): Promise<WikiPageResponse> => {
    return fetchApi<WikiPageResponse>('/wiki/pages', {
      method: 'POST',
      body: JSON.stringify(pageData),
    });
  },

  updatePage: async (id: number, pageData: UpdateWikiPageRequest): Promise<WikiPageResponse> => {
    return fetchApi<WikiPageResponse>(`/wiki/pages/${id}`, {
      method: 'PUT',
      body: JSON.stringify(pageData),
    });
  },

  publishPage: async (id: number): Promise<WikiPageResponse> => {
    return fetchApi<WikiPageResponse>(`/wiki/pages/${id}/publish`, {
      method: 'POST',
    });
  },

  deletePage: async (id: number): Promise<void> => {
    return fetchApi<void>(`/wiki/pages/${id}`, {
      method: 'DELETE',
    });
  },

  searchPages: async (keyword: string): Promise<WikiSearchResponse> => {
    const qs = encodeURIComponent(keyword);
    return fetchApi<WikiSearchResponse>(`/wiki/pages/search?q=${qs}`);
  },

  uploadImage: async (file: File, userId?: number): Promise<ImageUploadResponse> => {
    const formData = new FormData();
    formData.append('file', file);
    if (userId) {
      formData.append('userId', String(userId));
    }

    const url = `${API_BASE_URL}/wiki/images/upload`;
    const token = typeof window !== 'undefined' ? localStorage.getItem('pmis-token') : null;

    const response = await fetch(url, {
      method: 'POST',
      body: formData,
      headers: token ? { 'Authorization': `Bearer ${token}` } : {},
      credentials: 'include',
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || `Upload failed: ${response.status}`);
    }

    return response.json();
  },

  getComments: async (wikiPageId: number): Promise<WikiCommentResponse[]> => {
    return fetchApi<WikiCommentResponse[]>(`/wiki/comments/page/${wikiPageId}`);
  },

  createComment: async (wikiPageId: number, content: string): Promise<WikiCommentResponse> => {
    return fetchApi<WikiCommentResponse>('/wiki/comments', {
      method: 'POST',
      body: JSON.stringify({ wikiPageId, content }),
    });
  },

  deleteComment: async (commentId: number): Promise<void> => {
    return fetchApi<void>(`/wiki/comments/${commentId}`, {
      method: 'DELETE',
    });
  },

  // ========== Wiki Folder CRUD ==========
  getAllFolders: async (): Promise<WikiFolderResponse[]> => {
    return fetchApi<WikiFolderResponse[]>('/wiki/folders');
  },

  getFolderById: async (id: number): Promise<WikiFolderResponse> => {
    return fetchApi<WikiFolderResponse>(`/wiki/folders/${id}`);
  },

  createFolder: async (folderData: CreateWikiFolderRequest): Promise<WikiFolderResponse> => {
    return fetchApi<WikiFolderResponse>('/wiki/folders', {
      method: 'POST',
      body: JSON.stringify(folderData),
    });
  },

  updateFolder: async (id: number, folderData: UpdateWikiFolderRequest): Promise<WikiFolderResponse> => {
    return fetchApi<WikiFolderResponse>(`/wiki/folders/${id}`, {
      method: 'PUT',
      body: JSON.stringify(folderData),
    });
  },

  deleteFolder: async (id: number): Promise<void> => {
    return fetchApi<void>(`/wiki/folders/${id}`, {
      method: 'DELETE',
    });
  },
};

/**
 * Rewrites backend-relative URLs in HTML attributes (src/href/srcset/poster)
 * to absolute URLs using the API origin. Works both on SSR (Node) and the browser.
 *
 * Ensures images and media work regardless of whether Next.js proxy rewrites
 * are active or whether the backend stores URLs as relative /api/... paths.
 *
 * Paths rewritten (only if not already absolute / protocol-relative / data/blob):
 *   /api/...      → ${BACKEND_ORIGIN}/api/...
 *   /uploads/...  → ${BACKEND_ORIGIN}/uploads/...
 *   /wiki/...     → ${BACKEND_ORIGIN}/wiki/...
 *
 * All other URLs (http:, https:, //, data:, blob:, cid:, mailto:) are left untouched.
 */
export function rewriteWikiMediaUrls(
  html: string,
  apiBaseUrl: string = API_BASE_URL
): string {
  if (!html || typeof html !== 'string') return html;
  // Derive backend origin without trailing /api suffix, e.g. http://localhost:8080/api → http://localhost:8080
  const origin = apiBaseUrl.replace(/\/api\/?$/, '');
  if (!origin) return html;

  const RE_ATTR = /\b(src|href|srcset|poster)\s*=\s*(['"])(.*?)\2/gi;

  return html.replace(RE_ATTR, (match, attr: string, quote: string, value: string) => {
    if (!value) return match;
    const trimmed = value.trim();

    // Already absolute / scheme-ful / protocol-relative / data/blob/cid → skip
    if (
      /^[a-z][a-z0-9+.-]*:/i.test(trimmed) || // http:, https:, data:, blob:, mailto:, etc.
      trimmed.startsWith('//') // protocol-relative: //cdn.example.com/...
    ) {
      return match;
    }

    // Rewrite only paths that clearly point to backend-served media / assets
    const needsRewrite =
      trimmed.startsWith('/api/') ||
      trimmed.startsWith('/uploads/') ||
      trimmed.startsWith('/wiki/');

    if (!needsRewrite) return match;

    return `${attr}=${quote}${origin}${trimmed}${quote}`;
  });
}

/**
 * Inverse of rewriteWikiMediaUrls — strips the backend origin from absolute URLs
 * in HTML attributes, converting them back to backend-relative paths.
 *
 * This ensures consistent storage in the database: images are always stored as
 * relative paths like /api/wiki/images/xxx.png, regardless of whether they were
 * inserted via toolbar (relative), copy-pasted from a wiki view page (absolute),
 * or pasted from another source.
 *
 * URLs that do NOT point to our backend origin are left untouched.
 */
export function normalizeWikiMediaUrlsToRelative(
  html: string,
  apiBaseUrl: string = API_BASE_URL
): string {
  if (!html || typeof html !== 'string') return html;
  const origin = apiBaseUrl.replace(/\/api\/?$/, '');
  if (!origin) return html;

  const originsToNormalize = [
    origin.replace(/\/$/, ''),
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:8080',
    'http://127.0.0.1:8080',
  ];

  const RE_ATTR = /\b(src|href|srcset|poster)\s*=\s*(['"])(.*?)\2/gi;

  return html.replace(RE_ATTR, (match, attr: string, quote: string, value: string) => {
    if (!value) return match;
    let trimmed = value.trim();

    for (const o of originsToNormalize) {
      if (trimmed.startsWith(o + '/')) {
        trimmed = trimmed.substring(o.length);
        break;
      }
    }

    return `${attr}=${quote}${trimmed}${quote}`;
  });
}

/* ============================================================
 * Notification pipeline
 * ============================================================ */

export interface NotificationResponse {
  id: number;
  type: string;
  readStatus: boolean;
  createdAt: string;
  title: string;
  actionUrl: string;
}

export interface NotificationsListResponse {
  items: NotificationResponse[];
  unreadCount: number;
}

export const notificationApi = {
  list: (limit = 30) =>
    fetchApi<NotificationsListResponse>(`/notifications?limit=${limit}`),
  unreadCount: () =>
    fetchApi<{ unreadCount: number }>('/notifications/unread-count'),
  markRead: (id: number) =>
    fetchApi<{ ok: boolean }>(`/notifications/${id}/read`, {
      method: 'PATCH',
    }),
  markAllRead: () =>
    fetchApi<{ ok: boolean; updatedCount: number }>(
      '/notifications/mark-all-read',
      { method: 'PATCH' }
    ),
};

// ========== Patent module ==========

export interface PatentListResponse {
  id: number;
  title: string;
  /** Applicant's original draft title (differs from title only after admin edits). */
  originalTitle?: string | null;
  inventors: string[];
  applicationType?: string | null;
  /** Statutory patent category: INVENTION | UTILITY_MODEL | DESIGN. */
  patentCategory: string;
  status: string;
  applicationNumber?: string | null;
  certificateNumber?: string | null;
  creatorId: number;
  creatorName?: string | null;
  submitDate?: string | null;
  receivedDate?: string | null;
  paidDate?: string | null;
  acceptedDate?: string | null;
  preliminaryPassedDate?: string | null;
  publishedDate?: string | null;
  priorityGrantedDate?: string | null;
  substantiveExamDate?: string | null;
  oaNotificationDate?: string | null;
  grantFeePaidDate?: string | null;
  grantedDate?: string | null;
}

export interface AllowedTransitionResponse {
  toStatus: string;
  requiresAttachment: boolean;
  requiresApplicationNumber: boolean;
  requiresCertificateNumber: boolean;
  requiresApplicationTypeConfirm: boolean;
}

export interface PatentAttachmentResponse {
  id: number;
  category: string;
  fileName: string;
  fileSize?: number | null;
  contentType?: string | null;
  uploadedBy: number;
  uploadedByName?: string | null;
  uploadedAt: string;
  historyId?: number | null;
}

export interface PatentCommentResponse {
  id: number;
  isSystem: boolean;
  authorId?: number | null;
  authorName?: string | null;
  content: string;
  createdAt: string;
}

export interface PatentHistoryResponse {
  id: number;
  fromStatus: string;
  toStatus: string;
  eventDate: string;
  operatorId: number;
  operatorName?: string | null;
  applicationNumber?: string | null;
  certificateNumber?: string | null;
  applicationType?: string | null;
  undone: boolean;
  undoneAt?: string | null;
  createdAt: string;
}

export interface PatentDetailResponse extends PatentListResponse {
  projectId?: number | null;
  createdAt: string;
  updatedAt: string;
  viewerIsCreator: boolean;
  viewerIsPatentAdmin: boolean;
  allowedTransitions: AllowedTransitionResponse[];
  attachments: PatentAttachmentResponse[];
  comments: PatentCommentResponse[];
  history: PatentHistoryResponse[];
}

export interface PatentAdminResponse {
  userId: number;
  userName?: string | null;
  userEmail?: string | null;
  grantedBy: number;
  grantedByName?: string | null;
  grantedAt: string;
}

/** Multipart helper: never sets Content-Type so the browser adds the multipart boundary. */
async function fetchPatentForm<T>(endpoint: string, formData: FormData, method: string = 'POST'): Promise<T> {
  const url = `${API_BASE_URL}${endpoint}`;
  const token = typeof window !== 'undefined' ? getAuthToken() : null;

  const response = await fetch(url, {
    method,
    body: formData,
    headers: token ? { 'Authorization': `Bearer ${token}` } : {},
    credentials: 'include',
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || errorData.message || `Request failed: ${response.status}`);
  }
  const text = await response.text();
  return text ? (JSON.parse(text) as T) : ({} as T);
}

export interface PatentTransitionParams {
  toStatus: string;
  eventDate?: string;
  applicationNumber?: string;
  certificateNumber?: string;
  applicationType?: string;
}

export const patentApi = {
  list: (q?: string, scope: 'all' | 'mine' | 'granted' = 'all') => {
    const params = new URLSearchParams({ scope });
    if (q) params.set('q', q);
    return fetchApi<{ items: PatentListResponse[]; total: number; viewerIsPatentAdmin: boolean }>(
      `/patents?${params.toString()}`
    );
  },

  getById: (id: number) => fetchApi<PatentDetailResponse>(`/patents/${id}`),

  create: (title: string, inventors: string[], file?: File | null, patentCategory?: string) => {
    const formData = new FormData();
    formData.append('title', title);
    formData.append('inventors', JSON.stringify(inventors));
    if (patentCategory) formData.append('patentCategory', patentCategory);
    if (file) formData.append('file', file);
    return fetchPatentForm<PatentDetailResponse>('/patents', formData);
  },

  update: (id: number, title: string, inventors: string[], file?: File | null, patentCategory?: string) => {
    const formData = new FormData();
    formData.append('title', title);
    formData.append('inventors', JSON.stringify(inventors));
    if (patentCategory) formData.append('patentCategory', patentCategory);
    if (file) formData.append('file', file);
    return fetchPatentForm<PatentDetailResponse>(`/patents/${id}`, formData, 'PUT');
  },

  transition: (id: number, params: PatentTransitionParams, file?: File | null) => {
    const formData = new FormData();
    formData.append('toStatus', params.toStatus);
    if (params.eventDate) formData.append('eventDate', params.eventDate);
    if (params.applicationNumber) formData.append('applicationNumber', params.applicationNumber);
    if (params.certificateNumber) formData.append('certificateNumber', params.certificateNumber);
    if (params.applicationType) formData.append('applicationType', params.applicationType);
    if (file) formData.append('file', file);
    return fetchPatentForm<PatentDetailResponse>(`/patents/${id}/transition`, formData);
  },

  undoTransition: (id: number) =>
    fetchApi<PatentDetailResponse>(`/patents/${id}/transition/undo`, { method: 'POST' }),

  delete: (id: number) =>
    fetchApi<void>(`/patents/${id}`, { method: 'DELETE' }),

  addComment: (id: number, content: string) =>
    fetchApi<PatentDetailResponse>(`/patents/${id}/comments`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),

  /** Fetch the file as a blob (Authorization header) and trigger a browser download. */
  downloadAttachment: async (id: number, attachmentId: number, fileName: string) => {
    const token = typeof window !== 'undefined' ? getAuthToken() : null;
    const response = await fetch(
      `${API_BASE_URL}/patents/${id}/attachments/${attachmentId}/download`,
      {
        headers: token ? { 'Authorization': `Bearer ${token}` } : {},
        credentials: 'include',
      }
    );
    if (!response.ok) {
      throw new Error(`Download failed: ${response.status}`);
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  },
};

export const patentAdminApi = {
  list: () => fetchApi<PatentAdminResponse[]>('/patent-admins'),
  grant: (userId: number) =>
    fetchApi<PatentAdminResponse>('/patent-admins', {
      method: 'POST',
      body: JSON.stringify({ userId }),
    }),
  revoke: (userId: number) =>
    fetchApi<{ ok: boolean }>(`/patent-admins/${userId}`, { method: 'DELETE' }),
};

export interface PatentTemplateResponse {
  id: number;
  fileName: string;
  fileSize: number;
  contentType?: string | null;
  uploadedByName?: string | null;
  uploadedAt: string;
}

export interface PatentGuideResponse {
  wikiPageId: number;
  title: string;
}

export const patentSettingsApi = {
  // ----- templates -----
  listTemplates: () => fetchApi<PatentTemplateResponse[]>('/patents/templates'),

  uploadTemplate: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return fetchPatentForm<PatentTemplateResponse>('/patents/admin/templates', formData);
  },

  deleteTemplate: (id: number) =>
    fetchApi<{ ok: boolean }>(`/patents/admin/templates/${id}`, { method: 'DELETE' }),

  /** Fetch the template as a blob (Authorization header) and trigger a browser download. */
  downloadTemplate: async (id: number, fileName: string) => {
    const token = typeof window !== 'undefined' ? getAuthToken() : null;
    const response = await fetch(`${API_BASE_URL}/patents/templates/${id}/download`, {
      headers: token ? { 'Authorization': `Bearer ${token}` } : {},
      credentials: 'include',
    });
    if (!response.ok) {
      throw new Error(`Download failed: ${response.status}`);
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  },

  // ----- guide doc -----
  getGuide: () => fetchApi<PatentGuideResponse | null>('/patents/guide'),
  linkGuide: (wikiPageId: number) =>
    fetchApi<PatentGuideResponse>('/patents/admin/guide', {
      method: 'POST',
      body: JSON.stringify({ wikiPageId }),
    }),
  createGuide: (title?: string) =>
    fetchApi<PatentGuideResponse>('/patents/admin/guide/create', {
      method: 'POST',
      body: JSON.stringify({ title }),
    }),
  unlinkGuide: () =>
    fetchApi<{ ok: boolean }>('/patents/admin/guide', { method: 'DELETE' }),
};

export { API_BASE_URL };