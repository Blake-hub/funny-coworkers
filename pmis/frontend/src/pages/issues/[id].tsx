import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useTranslation } from 'react-i18next';
import Layout from '@/components/Layout/Layout';
import RichTextEditor, { valueHasContent } from '@/components/RichTextEditor';
import TeamProjectConflictDialog, { ConflictOption } from '@/components/TeamProjectConflictDialog';
import { issueApi, issueStatusApi, projectApi, userApi, teamApi, type IssueCommentResponse, type IssueFollowStatus, type IssueResponse, type IssueStatusResponse, type ProjectResponse, type UserResponse, type TeamResponse, type UpdateIssueRequest, type ConflictResolution, type TeamProjectConflictData, isTeamProjectConflict } from '@/services/api';
import { ArrowLeft, ChevronLeft, ChevronRight, ChevronDown, Calendar, User, Tag, Clock, AlertCircle, CheckCircle, AlertTriangle, Play, Pencil, Minus, Smile, Paperclip, Plus, Send, X, Bell, BellOff } from 'lucide-react';
import type { GetServerSidePropsContext, GetServerSidePropsResult } from 'next';

const ISSUE_KEY_PATTERN = /^([A-Za-z0-9]{2,10})-(\d+)$/;

export async function getServerSideProps(context: GetServerSidePropsContext): Promise<GetServerSidePropsResult<{ issueId: string }>> {
  const token = context.req.cookies['pmis-token'];
  const rawId = (context.params?.id as string) || '';

  if (!token) {
    return {
      redirect: {
        destination: `/login?redirect=${encodeURIComponent(context.resolvedUrl)}`,
        statusCode: 302,
      },
    };
  }

  if (/^\d+$/.test(rawId)) {
    return {
      props: {
        issueId: rawId,
      },
    };
  }

  const match = rawId.match(ISSUE_KEY_PATTERN);
  if (!match) {
    return { notFound: true };
  }

  const backend = (process.env.BACKEND_URL || 'http://localhost:8080').replace(/\/api$/, '');
  try {
    const response = await fetch(
      `${backend}/api/issues/resolve/${encodeURIComponent(match[1])}/${match[2]}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!response.ok) {
      return { notFound: true };
    }
    const resolved = await response.json() as { issueId: number; currentKey: string; current: boolean };
    if (!resolved.current) {
      return {
        redirect: {
          destination: `/issues/${resolved.currentKey}`,
          statusCode: 302,
        },
      };
    }
    return {
      props: {
        issueId: String(resolved.issueId),
      },
    };
  } catch (error) {
    return { notFound: true };
  }
}

// The editor appends an empty paragraph after a trailing table so the caret can be
// placed below it. The stored HTML does not contain that paragraph, so the read-only
// view needs the same trailing line to keep the container height identical.
function htmlForReadOnlyView(html: string | null | undefined) {
  const content = html ?? '';
  return /<\/table>\s*$/i.test(content) ? `${content}<p></p>` : content;
}

export default function IssueDetail({ issueId }: { issueId: string }) {
  const router = useRouter();
  const { t, i18n } = useTranslation();
  const { isAuthenticated, loading: authLoading, user } = useAuth();
  const { addToast } = useToast();
  const dateLocale = i18n.language?.startsWith('zh') ? 'zh-CN' : 'en-US';

  const priorityConfig: Record<number, { label: string; color: string; icon: typeof AlertCircle }> = {
    0: { label: t('common.priorityNone'), color: '#808080', icon: Minus },
    1: { label: t('common.priorityUrgent'), color: '#dc2626', icon: AlertTriangle },
    2: { label: t('common.priorityHigh'), color: '#f59e0b', icon: AlertCircle },
    3: { label: t('common.priorityMedium'), color: '#3b82f6', icon: Clock },
    4: { label: t('common.priorityLow'), color: '#10b981', icon: CheckCircle },
  };

  const [issue, setIssue] = useState<IssueResponse | null>(null);
  const [statuses, setStatuses] = useState<IssueStatusResponse[]>([]);
  const [projects, setProjects] = useState<ProjectResponse[]>([]);
  const [users, setUsers] = useState<UserResponse[]>([]);
  const [teams, setTeams] = useState<TeamResponse[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [comments, setComments] = useState<IssueCommentResponse[]>([]);
  const [commentContent, setCommentContent] = useState('');
  const [postingComment, setPostingComment] = useState(false);
  const [followStatus, setFollowStatus] = useState<IssueFollowStatus | null>(null);
  const [followBusy, setFollowBusy] = useState(false);

  const [showAssignmentEditor, setShowAssignmentEditor] = useState(false);
  const [draftTeamId, setDraftTeamId] = useState<number | null>(null);
  const [draftProjectId, setDraftProjectId] = useState<number | null>(null);
  const [assignmentConflict, setAssignmentConflict] = useState<{
    payload: UpdateIssueRequest;
    conflict: TeamProjectConflictData;
  } | null>(null);

  const [isRightPanelCollapsed, setIsRightPanelCollapsed] = useState(false);
  const [cardExpandedStates, setCardExpandedStates] = useState({
    properties: true,
    updates: true,
  });

  const [editingField, setEditingField] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [initialValue, setInitialValue] = useState('');
  const [clickCoords, setClickCoords] = useState<{ x: number; y: number } | null>(null);
  const [showAssigneeDropdown, setShowAssigneeDropdown] = useState(false);
  const [assigneeSearch, setAssigneeSearch] = useState('');

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.push('/login');
    }
  }, [isAuthenticated, authLoading, router]);

  useEffect(() => {
    if (!authLoading && isAuthenticated) {
      fetchIssue();
      fetchStatuses();
      fetchProjects();
      fetchUsers();
      fetchTeams();
      fetchComments();
      fetchFollowStatus();
    }
  }, [issueId, authLoading, isAuthenticated]);

  // Close the assignee dropdown when clicking outside its wrapper.
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest('.issue-assignee-dropdown')) return;
      setShowAssigneeDropdown(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const fetchIssue = async () => {
    try {
      setIsLoading(true);
      const data = await issueApi.getIssueById(parseInt(issueId));
      setIssue(data);
    } catch (error) {
      console.error('Failed to fetch issue:', error);
      if (error instanceof Error) {
        addToast('error', error.message);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const fetchStatuses = async () => {
    try {
      const data = await issueStatusApi.getAllStatuses();
      setStatuses(data);
    } catch (error) {
      console.error('Failed to fetch statuses:', error);
    }
  };

  const fetchProjects = async () => {
    if (!user?.id) return;
    
    try {
      const data = await projectApi.getAccessibleProjects();
      setProjects(data);
    } catch (error) {
      console.error('Failed to fetch projects:', error);
    }
  };

  const fetchUsers = async () => {
    try {
      const data = await userApi.getAllUsers();
      setUsers(data);
    } catch (error) {
      console.error('Failed to fetch users:', error);
    }
  };

  const fetchTeams = async () => {
    try {
      const data = await teamApi.getAllTeams();
      setTeams(data);
    } catch (error) {
      console.error('Failed to fetch teams:', error);
    }
  };

  const fetchComments = async () => {
    try {
      const data = await issueApi.getIssueComments(parseInt(issueId));
      setComments(data);
    } catch (error) {
      console.error('Failed to fetch comments:', error);
    }
  };

  const fetchFollowStatus = async () => {
    try {
      const data = await issueApi.getIssueFollowStatus(parseInt(issueId));
      setFollowStatus(data);
    } catch (error) {
      console.error('Failed to fetch follow status:', error);
    }
  };

  const handleToggleFollow = async () => {
    if (!issue || followBusy || !followStatus) return;
    setFollowBusy(true);
    try {
      const next = followStatus.following
        ? await issueApi.unfollowIssue(issue.id)
        : await issueApi.followIssue(issue.id);
      setFollowStatus(next);
      addToast('success', next.following ? t('issues.followed') : t('issues.unfollowed'));
    } catch (error) {
      console.error('Failed to toggle follow:', error);
      addToast('error', t('issues.followFailed'));
    } finally {
      setFollowBusy(false);
    }
  };

  const handlePostComment = async () => {
    if (!issue || postingComment || !valueHasContent(commentContent)) return;
    setPostingComment(true);
    try {
      const created = await issueApi.createIssueComment(issue.id, commentContent);
      setComments(prev => [...prev, created]);
      setCommentContent('');
      addToast('success', t('issues.commentPosted'));
    } catch (error) {
      console.error('Failed to post comment:', error);
      addToast('error', t('issues.commentPostFailed'));
    } finally {
      setPostingComment(false);
    }
  };

  const currentTeam = issue ? teams.find(team => team.id === issue.teamId) : undefined;
  const canEditAssignment = !!issue && !!user && (
    user.role === 'ADMIN'
    || issue.reporterId === Number(user.id)
    || currentTeam?.ownerId === Number(user.id)
  );

  const applyIssueUpdate = async (payload: UpdateIssueRequest, action?: ConflictResolution) => {
    if (!issue) return;
    const previousTeamId = issue.teamId;
    const previousNumber = issue.teamIssueNumber;
    const result = await issueApi.updateIssue(
      issue.id,
      action ? { ...payload, conflictResolution: action } : payload
    );
    setIssue(result);
    const keyChanged = result.teamId !== previousTeamId || result.teamIssueNumber !== previousNumber;
    if (keyChanged && result.teamIdentifier && result.teamIssueNumber != null) {
      addToast('success', t('issues.numberUpdated', {
        key: `${result.teamIdentifier}-${result.teamIssueNumber}`,
      }));
    } else {
      addToast('success', t('common.changesSaved'));
    }
  };

  const handleAssignmentError = (error: unknown, payload: UpdateIssueRequest) => {
    if (isTeamProjectConflict(error)) {
      setAssignmentConflict({ payload, conflict: error.data });
      return;
    }
    console.error('Failed to update issue assignment:', error);
    addToast('error', error instanceof Error ? error.message : t('common.saveFailed'));
  };

  const resolveAssignmentConflict = async (action: ConflictResolution) => {
    if (!assignmentConflict) return;
    try {
      await applyIssueUpdate(assignmentConflict.payload, action);
      setAssignmentConflict(null);
      setShowAssignmentEditor(false);
    } catch (error) {
      console.error('Failed to resolve assignment conflict:', error);
      addToast('error', error instanceof Error ? error.message : t('common.saveFailed'));
    }
  };

  const getConflictOptions = (): ConflictOption[] => {
    if (!assignmentConflict) return [];
    const projectChanged = assignmentConflict.payload.projectId !== undefined;
    return assignmentConflict.conflict.allowedActions.map(action => {
      if (action === 'ADD_TEAM_TO_PROJECT') {
        return {
          action,
          label: projectChanged
            ? t('issues.conflictAddTeamToProject')
            : t('issues.conflictAddTeamToCurrentProject'),
        };
      }
      if (action === 'DETACH_PROJECT') {
        return {
          action,
          label: t('issues.conflictDetachProject'),
          description: t('issues.conflictDetachProjectHint'),
        };
      }
      return {
        action,
        label: t('issues.conflictMoveToProjectTeam'),
        description: t('issues.conflictMoveToProjectTeamHint'),
      };
    });
  };

  const openAssignmentEditor = () => {
    if (!issue) return;
    setDraftTeamId(issue.teamId);
    setDraftProjectId(issue.projectId);
    setShowAssignmentEditor(true);
  };

  const saveAssignment = async () => {
    if (!issue) return;
    const payload: UpdateIssueRequest = {};
    if (draftTeamId !== null && draftTeamId !== issue.teamId) {
      payload.teamId = draftTeamId;
    }
    if (draftProjectId !== issue.projectId) {
      payload.projectId = draftProjectId ?? 0;
    }
    if (payload.teamId === undefined && payload.projectId === undefined) {
      setShowAssignmentEditor(false);
      return;
    }
    try {
      await applyIssueUpdate(payload);
      setShowAssignmentEditor(false);
    } catch (error) {
      handleAssignmentError(error, payload);
    }
  };

  const handleStartEdit = (field: string, value: string, e?: React.MouseEvent) => {
    setEditingField(field);
    setEditValue(value);
    setInitialValue(value);
    setClickCoords(e ? { x: e.clientX, y: e.clientY } : null);
  };

  const handleCancelEdit = () => {
    setEditingField(null);
    setEditValue('');
    setInitialValue('');
  };

  const handleSaveEdit = async () => {
    if (!issue || !editingField) {
      return;
    }

    const currentValue = (issue as unknown as Record<string, unknown>)[editingField];
    const newValue = editingField === 'description' ? editValue : editValue.trim();

    if (currentValue === newValue) {
      handleCancelEdit();
      return;
    }

    try {
      const result = await issueApi.updateIssue(issue.id, { [editingField]: newValue });
      setIssue(result);
      addToast('success', t('common.changesSaved'));
    } catch (error) {
      console.error('Failed to update issue:', error);
      if (error instanceof Error) {
        addToast('error', error.message);
      }
    } finally {
      handleCancelEdit();
    }
  };

  const handleUpdateProperty = async (field: string, value: number | string | null) => {
    if (!issue) return;

    const currentValue = (issue as unknown as Record<string, unknown>)[field];
    if (currentValue === value) {
      return;
    }
    if ((field === 'teamId' || field === 'projectId') && !canEditAssignment) {
      addToast('error', t('issues.assignmentNoPermission'));
      return;
    }

    const payload = { [field]: value } as UpdateIssueRequest;
    try {
      await applyIssueUpdate(payload);
    } catch (error) {
      if (field === 'teamId' || field === 'projectId') {
        handleAssignmentError(error, payload);
        return;
      }
      console.error('Failed to update issue:', error);
      if (error instanceof Error) {
        addToast('error', error.message);
      }
    }
  };

  const toggleCard = (card: keyof typeof cardExpandedStates) => {
    setCardExpandedStates(prev => ({
      ...prev,
      [card]: !prev[card],
    }));
  };

  const getStatusById = (id: number) => statuses.find(s => s.id === id);
  const getProjectById = (id: number | null) => id ? projects.find(p => p.id === id) : null;
  const getUserById = (id: number | null) => id ? users.find(u => u.id === id) : null;
  const getPriorityConfig = (id: number | null) => id !== null ? priorityConfig[id] : null;

  if (authLoading || isLoading || !issue) {
    return (
      <Layout>
        <div className="flex items-center justify-center h-full">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-600"></div>
        </div>
      </Layout>
    );
  }

  const currentStatus = getStatusById(issue.statusId);
  const currentProject = getProjectById(issue.projectId);
  const assignee = getUserById(issue.assigneeId);
  const reporter = getUserById(issue.reporterId);
  const priority = getPriorityConfig(issue.priorityId);

  return (
    <Layout>
      <div className="flex flex-col h-full">
        {/* Header - Fixed at top, not scrollable */}
        <div className="h-12 border-b border-gray-200 flex items-center justify-between px-4 flex-shrink-0 bg-white">
          <div className="flex items-center gap-4">
            <button
              onClick={() => router.push('/issues')}
              className="flex items-center gap-1 text-gray-600 hover:text-gray-800 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="text-sm font-medium">{t('issues.backToIssues')}</span>
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleToggleFollow}
              disabled={followBusy || !followStatus}
              className={`flex items-center gap-1 px-2 py-1 rounded text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                followStatus?.following
                  ? 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
              title={followStatus?.following ? t('issues.following') : t('issues.follow')}
            >
              {followStatus?.following ? (
                <BellOff className="w-3.5 h-3.5" />
              ) : (
                <Bell className="w-3.5 h-3.5" />
              )}
              <span>{followStatus?.following ? t('issues.following') : t('issues.follow')}</span>
              {followStatus && followStatus.followerCount > 0 && (
                <span className="text-gray-400">{followStatus.followerCount}</span>
              )}
            </button>
            <button
              onClick={() => setIsRightPanelCollapsed(!isRightPanelCollapsed)}
              className="flex items-center justify-center p-1.5 hover:bg-gray-100 rounded transition-colors"
            >
              {isRightPanelCollapsed ? (
                <ChevronRight className="w-4 h-4 text-gray-500" />
              ) : (
                <ChevronLeft className="w-4 h-4 text-gray-500" />
              )}
            </button>
          </div>
        </div>

        {/* Content Area - Left panel scrolls, right panel is static */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left Panel - Scrollable */}
          <div className={`flex-1 overflow-y-auto transition-all duration-300 ${isRightPanelCollapsed ? 'w-full' : 'w-[70%]'}`}>
            <div className="px-8 py-6 space-y-4">
              {/* Issue Title */}
              <div className="flex items-start gap-3">
                <span className="text-sm text-gray-400 font-mono mt-1">
                {issue.teamIdentifier && issue.teamIssueNumber ? `${issue.teamIdentifier}-${issue.teamIssueNumber}` : `#${issue.id}`}
              </span>
                {editingField === 'title' ? (
                  <input
                    type="text"
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    onBlur={handleSaveEdit}
                    className="flex-1 text-lg font-semibold border-0 px-0 py-0 focus:ring-0 focus:outline-none bg-transparent"
                    placeholder={t('issues.titlePlaceholder')}
                    autoFocus
                  />
                ) : (
                  <h2
                    className="flex-1 text-lg font-semibold text-gray-800 cursor-pointer hover:text-gray-600 transition-colors"
                    onClick={() => handleStartEdit('title', issue.title)}
                  >
                    {issue.title}
                  </h2>
                )}
              </div>

              {/* Description */}
              <div>
                <span
                  className="text-xs font-semibold text-gray-500 ">
                  {t('issues.description')}
                </span>
                <div className="min-h-[80px] py-2">
                  {editingField === 'description' ? (
                    <RichTextEditor
                      value={editValue}
                      onChange={(content) => setEditValue(content)}
                      onBlur={() => handleSaveEdit()}
                      placeholder={t('issues.descriptionPlaceholder')}
                      className="border-0"
                      data-testid="issue-description-editor"
                      showToolbar={false}
                      enableDragHandle={false}
                      clickCoords={clickCoords}
                    />
                  ) : (
                    <div
                      className="rte-view min-h-[60px] cursor-pointer hover:text-gray-800"
                      onClick={(e) => handleStartEdit('description', issue.description || '', e)}
                      dangerouslySetInnerHTML={{ __html: valueHasContent(issue.description) ? htmlForReadOnlyView(issue.description) : `<p class="text-gray-400 text-sm">${t('issues.descriptionPlaceholder')}</p>` }}
                    />
                  )}
                </div>
                {/* Action Icons */}
                <div className="flex items-center gap-4 mt-2">
                  <button className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 transition-colors">
                    <Smile className="w-4 h-4" />
                    <span className="text-xs">{t('issues.addReaction')}</span>
                  </button>
                  <button className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 transition-colors">
                    <Paperclip className="w-4 h-4" />
                    <span className="text-xs">{t('issues.attachFiles')}</span>
                  </button>
                </div>
              </div>

              {/* Add Sub-Issues Button */}
              <button className="flex items-center gap-1 text-sm text-gray-600 hover:text-gray-800 hover:bg-gray-100 rounded transition-colors">
                <Plus className="w-4 h-4" />
                <span>{t('issues.addSubIssues')}</span>
              </button>

              {/* Relation Dropdowns */}
              <div className="flex items-center gap-2">
                <select className="text-xs text-gray-700 border border-gray-200 rounded px-2 py-1.5 focus:outline-none focus:border-gray-300">
                  <option value="related">{t('issues.relatedTo')}</option>
                  <option value="blocked">{t('issues.blockedBy')}</option>
                  <option value="belong">{t('issues.belongTo')}</option>
                </select>
                <select className="flex-1 text-xs text-gray-700 border border-gray-200 rounded px-2 py-1.5 focus:outline-none focus:border-gray-300">
                  <option value="">{t('issues.searchIssues')}</option>
                  {/* TODO i18n: mock demo options, not wired to data */}
                  <option value="1">#1 - Issue One</option>
                  <option value="2">#2 - Issue Two</option>
                  <option value="3">#3 - Issue Three</option>
                </select>
              </div>

              {/* Activity/Updates Section */}
              <div className="pt-4 border-t border-gray-100">
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{t('issues.activity')}</span>
                <div className="mt-4 space-y-6">
                  <div className="flex gap-3">
                    <div className="w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center flex-shrink-0">
                      <User className="w-4 h-4 text-gray-500" />
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-gray-800">{reporter?.name || t('common.unknown')}</span>
                        <span className="text-sm text-gray-500">{t('issues.createdThisIssue')}</span>
                      </div>
                      <div className="text-xs text-gray-400 mt-1">
                        {new Date(issue.createdAt).toLocaleDateString(dateLocale, {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Comments Section */}
                <div className="mt-6 space-y-4">
                  <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
                    {t('issues.comments')}
                  </span>

                  {comments.length === 0 ? (
                    <p className="text-xs text-gray-400">{t('issues.noComments')}</p>
                  ) : (
                    <div className="space-y-4">
                      {comments.map((comment) => (
                        <div key={comment.id} className="flex gap-3">
                          <div className="w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center flex-shrink-0">
                            <User className="w-4 h-4 text-gray-500" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-gray-800 text-sm">
                                {comment.userName || t('common.unknown')}
                              </span>
                              <span className="text-xs text-gray-400">
                                {new Date(comment.createdAt).toLocaleDateString(dateLocale, {
                                  year: 'numeric',
                                  month: 'short',
                                  day: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit'
                                })}
                              </span>
                            </div>
                            <div
                              className="rte-view text-sm text-gray-700 mt-1"
                              dangerouslySetInnerHTML={{ __html: comment.content }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex gap-3">
                    <div className="w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center flex-shrink-0">
                      <User className="w-4 h-4 text-gray-500" />
                    </div>
                    <div className="flex-1">
                      <div className="relative border border-gray-200 rounded-lg focus-within:border-gray-400">
                        <RichTextEditor
                          value={commentContent}
                          onChange={setCommentContent}
                          placeholder={t('issues.commentPlaceholder')}
                          className="border-0"
                          style={{ minHeight: '48px' }}
                          showToolbar={false}
                          enableDragHandle={false}
                          data-testid="issue-comment-editor"
                        />
                        <div className="flex items-center justify-end gap-3 px-3 pb-2">
                          <button
                            onClick={handlePostComment}
                            disabled={postingComment || !valueHasContent(commentContent)}
                            className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                            data-testid="post-comment-button"
                          >
                            {postingComment ? (
                              <div className="w-4 h-4 border-2 border-gray-400 border-t-transparent rounded-full animate-spin" />
                            ) : (
                              <Send className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Panel - Static, no scroll */}
          {!isRightPanelCollapsed && (
            <div className="w-[30%] bg-gray-50 overflow-y-auto">
              <div className="p-4 space-y-4">
                {/* Properties Card */}
                <div className="bg-white rounded-lg border border-gray-200">
                  <button
                    onClick={() => toggleCard('properties')}
                    className="w-full flex items-center justify-between px-4 py-3 hover:bg-gray-50 transition-colors"
                  >
                    <span className="text-sm font-medium text-gray-800">{t('common.properties')}</span>
                    <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${cardExpandedStates.properties ? 'rotate-180' : ''}`} />
                  </button>
                  {cardExpandedStates.properties && (
                    <div className="px-4 pb-4 space-y-3">
                      {/* Status */}
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-gray-500">{t('common.status')}</span>
                        <select
                          value={issue.statusId}
                          onChange={(e) => handleUpdateProperty('statusId', parseInt(e.target.value))}
                          className="text-xs text-gray-700 bg-transparent border-none outline-none cursor-pointer"
                        >
                          {statuses.map(status => (
                            <option key={status.id} value={status.id}>
                              {status.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Priority */}
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-gray-500">{t('common.priority')}</span>
                        <select
                          value={issue.priorityId ?? 0}
                          onChange={(e) => handleUpdateProperty('priorityId', parseInt(e.target.value))}
                          className="text-xs text-gray-700 bg-transparent border-none outline-none cursor-pointer"
                        >
                          {Object.entries(priorityConfig).map(([id, config]) => (
                            <option key={id} value={id}>
                              {config.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Team */}
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-gray-500">{t('common.team')}</span>
                        <select
                          value={issue.teamId ?? ''}
                          disabled={!canEditAssignment}
                          onChange={(e) => handleUpdateProperty('teamId', parseInt(e.target.value))}
                          className="text-xs text-gray-700 bg-transparent border-none outline-none cursor-pointer disabled:cursor-not-allowed disabled:text-gray-400"
                        >
                          {teams.map(team => (
                            <option key={team.id} value={team.id}>
                              {team.identifier}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Project */}
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-gray-500">{t('common.project')}</span>
                        <select
                          value={issue.projectId ?? ''}
                          disabled={!canEditAssignment}
                          onChange={(e) => handleUpdateProperty('projectId', e.target.value ? parseInt(e.target.value) : 0)}
                          className="text-xs text-gray-700 bg-transparent border-none outline-none cursor-pointer disabled:cursor-not-allowed disabled:text-gray-400"
                        >
                          <option value="">{t('common.none')}</option>
                          {projects.map(project => (
                            <option key={project.id} value={project.id}>
                              {project.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Combined team + project editing */}
                      <div className="pt-1 border-t border-gray-100">
                        <button
                          onClick={openAssignmentEditor}
                          disabled={!canEditAssignment}
                          className="text-xs text-gray-600 hover:text-gray-900 disabled:text-gray-300 disabled:cursor-not-allowed"
                        >
                          {t('issues.editAssignment')}
                        </button>
                        {!canEditAssignment && (
                          <p className="text-[11px] text-gray-400 mt-1">
                            {t('issues.assignmentNoPermission')}
                          </p>
                        )}
                      </div>

                      {/* Assignee */}
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-gray-500">{t('common.assignee')}</span>
                        <div className="relative issue-assignee-dropdown">
                          <button
                            onClick={() => {
                              setAssigneeSearch('');
                              setShowAssigneeDropdown(!showAssigneeDropdown);
                            }}
                            className="text-xs text-gray-700 hover:text-gray-900 cursor-pointer flex items-center gap-1"
                          >
                            {assignee?.name || t('common.unassigned')}
                            <ChevronDown className="w-3 h-3" />
                          </button>
                          {showAssigneeDropdown && (
                            <div className="absolute right-0 top-full mt-1 w-44 bg-white border border-gray-200 rounded-lg shadow-lg z-50">
                              <div className="p-1.5 border-b border-gray-100">
                                <input
                                  type="text"
                                  placeholder={t('common.search')}
                                  value={assigneeSearch}
                                  onChange={(e) => setAssigneeSearch(e.target.value)}
                                  className="w-full px-2 py-1 text-xs border border-gray-200 rounded focus:outline-none focus:border-blue-400"
                                  autoFocus
                                />
                              </div>
                              <div className="max-h-40 overflow-y-auto py-1">
                                <button
                                  onClick={() => {
                                    handleUpdateProperty('assigneeId', null);
                                    setShowAssigneeDropdown(false);
                                  }}
                                  className={`w-full text-left px-3 py-1.5 text-xs hover:bg-gray-100 ${
                                    issue.assigneeId === null ? 'bg-gray-100' : ''
                                  }`}
                                >
                                  {t('common.unassigned')}
                                </button>
                                {users
                                  .filter((user) => user.name.toLowerCase().includes(assigneeSearch.toLowerCase()))
                                  .map((user) => (
                                    <button
                                      key={user.id}
                                      onClick={() => {
                                        handleUpdateProperty('assigneeId', user.id);
                                        setShowAssigneeDropdown(false);
                                      }}
                                      className={`w-full text-left px-3 py-1.5 text-xs hover:bg-gray-100 ${
                                        issue.assigneeId === user.id ? 'bg-gray-100' : ''
                                      }`}
                                    >
                                      {user.name}
                                    </button>
                                  ))}
                                {users.filter((user) => user.name.toLowerCase().includes(assigneeSearch.toLowerCase())).length === 0 && (
                                  <div className="px-3 py-1.5 text-xs text-gray-400">{t('common.none')}</div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Reporter */}
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-gray-500">{t('common.reporter')}</span>
                        <span className="text-xs text-gray-700">{reporter?.name || t('common.unknown')}</span>
                      </div>

                      {/* Labels */}
                      <div className="flex items-start justify-between">
                        <span className="text-xs text-gray-500 mt-1">{t('common.labels')}</span>
                        <div className="flex items-center gap-1">
                          <button className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700">
                            <Plus className="w-3 h-3" />
                            {t('issues.addLabel')}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Updates Card */}
                <div className="bg-white rounded-lg border border-gray-200">
                  <button
                    onClick={() => toggleCard('updates')}
                    className="w-full flex items-center justify-between px-4 py-3 hover:bg-gray-50 transition-colors"
                  >
                    <span className="text-sm font-medium text-gray-800">{t('common.updates')}</span>
                    <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${cardExpandedStates.updates ? 'rotate-180' : ''}`} />
                  </button>
                  {cardExpandedStates.updates && (
                    <div className="px-4 pb-4">
                      <div className="text-sm text-gray-500 text-center py-8">
                        {t('common.noUpdates')}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {showAssignmentEditor && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[55]">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-sm">
            <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100">
              <span className="text-sm font-semibold text-gray-800">
                {t('issues.assignmentEditorTitle')}
              </span>
              <button
                onClick={() => setShowAssignmentEditor(false)}
                className="p-1 hover:bg-gray-100 rounded transition-colors"
              >
                <X className="w-4 h-4 text-gray-500" />
              </button>
            </div>
            <div className="px-5 py-4 space-y-3">
              <div>
                <label className="block text-xs text-gray-500 mb-1">{t('common.team')}</label>
                <select
                  value={draftTeamId ?? ''}
                  onChange={(e) => setDraftTeamId(Number(e.target.value))}
                  className="w-full text-sm border border-gray-200 rounded px-2 py-1.5 focus:outline-none focus:border-gray-400"
                >
                  {teams.map(team => (
                    <option key={team.id} value={team.id}>
                      {team.identifier} - {team.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">{t('common.project')}</label>
                <select
                  value={draftProjectId ?? ''}
                  onChange={(e) => setDraftProjectId(e.target.value ? Number(e.target.value) : null)}
                  className="w-full text-sm border border-gray-200 rounded px-2 py-1.5 focus:outline-none focus:border-gray-400"
                >
                  <option value="">{t('common.none')}</option>
                  {projects.map(project => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-[11px] text-gray-400">{t('issues.assignmentEditorHint')}</p>
            </div>
            <div className="flex justify-end gap-2 px-5 py-3 border-t border-gray-100">
              <button
                onClick={() => setShowAssignmentEditor(false)}
                className="px-3 py-1.5 text-sm text-gray-600 hover:text-gray-800"
              >
                {t('common.cancel')}
              </button>
              <button
                onClick={saveAssignment}
                className="px-3 py-1.5 text-sm bg-gray-700 text-white rounded hover:bg-gray-800"
              >
                {t('common.save')}
              </button>
            </div>
          </div>
        </div>
      )}

      <TeamProjectConflictDialog
        show={!!assignmentConflict}
        title={t('issues.conflictTitle')}
        message={t('issues.conflictMessage')}
        options={getConflictOptions()}
        onChoose={resolveAssignmentConflict}
        onCancel={() => setAssignmentConflict(null)}
      />
    </Layout>
  );
}
