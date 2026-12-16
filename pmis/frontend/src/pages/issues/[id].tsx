import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useTranslation } from 'react-i18next';
import Layout from '@/components/Layout/Layout';
import RichTextEditor, { valueHasContent } from '@/components/RichTextEditor';
import TeamProjectConflictDialog, { ConflictOption } from '@/components/TeamProjectConflictDialog';
import { issueApi, issueStatusApi, projectApi, userApi, teamApi, labelApi, type IssueAttachmentResponse, type IssueLinkResponse, type IssueReactionResponse, type IssueCommentResponse, type IssueChangeLogResponse, type IssueFollowStatus, type IssueResponse, type IssueStatusResponse, type LabelResponse, type ProjectResponse, type UserResponse, type TeamResponse, type UpdateIssueRequest, type ConflictResolution, type TeamProjectConflictData, isTeamProjectConflict } from '@/services/api';
import { ArrowLeft, ChevronLeft, ChevronRight, ChevronDown, Calendar, User, Tag, Clock, AlertCircle, CheckCircle, AlertTriangle, Play, Pencil, Minus, Smile, Paperclip, Plus, Send, X, Bell, BellOff, Check, Trash2, Download } from 'lucide-react';
import hljs from 'highlight.js/lib/common';
import type { GetServerSidePropsContext, GetServerSidePropsResult } from 'next';

const ISSUE_KEY_PATTERN = /^([A-Za-z0-9]{2,10})-(\d+)$/;
const MAX_ATTACHMENT_SIZE = 50 * 1024 * 1024;
const MAX_ATTACHMENTS_PER_ISSUE = 20;
const MAX_COMMENT_LENGTH = 50000;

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

  // Inside a container the backend does not live on localhost, so prefer the
  // explicit BACKEND_URL and fall back to the API URL used by the client bundle.
  const backend = (process.env.BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8080').replace(/\/api$/, '');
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
  const [editingCommentId, setEditingCommentId] = useState<number | null>(null);
  const [editingCommentContent, setEditingCommentContent] = useState('');
  const [commentBusyId, setCommentBusyId] = useState<number | null>(null);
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
  const [issueLabels, setIssueLabels] = useState<LabelResponse[]>([]);
  const [allLabels, setAllLabels] = useState<LabelResponse[]>([]);
  const [showLabelDropdown, setShowLabelDropdown] = useState(false);
  const [labelSearch, setLabelSearch] = useState('');
  const [labelBusy, setLabelBusy] = useState(false);
  const [changes, setChanges] = useState<IssueChangeLogResponse[]>([]);
  const [attachments, setAttachments] = useState<IssueAttachmentResponse[]>([]);
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  const attachmentInputRef = useRef<HTMLInputElement | null>(null);
  const descriptionViewRef = useRef<HTMLDivElement | null>(null);
  const [links, setLinks] = useState<IssueLinkResponse[]>([]);
  const [allIssues, setAllIssues] = useState<IssueResponse[]>([]);
  const [linkType, setLinkType] = useState('RELATED');
  const [linkTargetId, setLinkTargetId] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);
  const [showSubIssueForm, setShowSubIssueForm] = useState(false);
  const [subIssueTitle, setSubIssueTitle] = useState('');
  const [reactions, setReactions] = useState<IssueReactionResponse[]>([]);
  const [showReactionPicker, setShowReactionPicker] = useState(false);
  const [reactionBusy, setReactionBusy] = useState(false);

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
      fetchIssueLabels();
      fetchAllLabels();
      fetchChanges();
      fetchAttachments();
      fetchLinks();
      fetchAllIssues();
      fetchReactions();
    }
  }, [issueId, authLoading, isAuthenticated]);

  // Close the assignee / label / reaction dropdowns when clicking outside their wrappers.
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (!target.closest('.issue-assignee-dropdown')) {
        setShowAssigneeDropdown(false);
      }
      if (!target.closest('.issue-label-dropdown')) {
        setShowLabelDropdown(false);
      }
      if (!target.closest('.issue-reaction-picker')) {
        setShowReactionPicker(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // The editor renders syntax highlighting through ProseMirror decorations, so the
  // persisted HTML only contains plain <pre><code>. Re-apply highlighting to the
  // read-only description so code blocks keep their colours after leaving edit mode.
  useEffect(() => {
    if (editingField === 'description') return;
    const root = descriptionViewRef.current;
    if (!root) return;
    root.querySelectorAll('pre code').forEach(block => {
      const code = block.textContent ?? '';
      if (!code.trim()) return;
      const languageClass = Array.from(block.classList).find(name => name.startsWith('language-'));
      const language = languageClass ? languageClass.replace('language-', '') : null;
      try {
        block.innerHTML = language && hljs.getLanguage(language)
          ? hljs.highlight(code, { language }).value
          : hljs.highlightAuto(code).value;
      } catch {
        // Keep the plain text when a language cannot be highlighted.
      }
    });
  }, [issue?.description, editingField]);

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

  const fetchIssueLabels = async () => {
    try {
      const data = await issueApi.getIssueLabels(parseInt(issueId));
      setIssueLabels(data);
    } catch (error) {
      console.error('Failed to fetch issue labels:', error);
    }
  };

  const fetchAllLabels = async () => {
    try {
      const data = await labelApi.getAllLabels();
      setAllLabels(data);
    } catch (error) {
      console.error('Failed to fetch labels:', error);
    }
  };

  const fetchChanges = async () => {
    try {
      const data = await issueApi.getIssueChanges(parseInt(issueId));
      setChanges(data);
    } catch (error) {
      console.error('Failed to fetch issue changes:', error);
    }
  };

  const fetchAttachments = async () => {
    try {
      const data = await issueApi.getIssueAttachments(parseInt(issueId));
      setAttachments(data);
    } catch (error) {
      console.error('Failed to fetch issue attachments:', error);
    }
  };

  const fetchLinks = async () => {
    try {
      const data = await issueApi.getIssueLinks(parseInt(issueId));
      setLinks(data);
    } catch (error) {
      console.error('Failed to fetch issue links:', error);
    }
  };

  const fetchAllIssues = async () => {
    try {
      const data = await issueApi.getAllIssues();
      setAllIssues(data);
    } catch (error) {
      console.error('Failed to fetch issues for linking:', error);
    }
  };

  const fetchReactions = async () => {
    try {
      const data = await issueApi.getIssueReactions(parseInt(issueId));
      setReactions(data);
    } catch (error) {
      console.error('Failed to fetch issue reactions:', error);
    }
  };

  const handleToggleReaction = async (emoji: string) => {
    if (!issue || reactionBusy) return;
    setReactionBusy(true);
    try {
      const next = await issueApi.toggleIssueReaction(issue.id, emoji);
      setReactions(next);
      setShowReactionPicker(false);
    } catch (error) {
      console.error('Failed to toggle reaction:', error);
      addToast('error', t('issues.reactionFailed'));
    } finally {
      setReactionBusy(false);
    }
  };

  const reactionSummary = reactions.reduce<Record<string, { count: number; mine: boolean }>>((acc, reaction) => {
    const entry = acc[reaction.emoji] || { count: 0, mine: false };
    entry.count += 1;
    if (user && reaction.userId === Number(user.id)) {
      entry.mine = true;
    }
    acc[reaction.emoji] = entry;
    return acc;
  }, {});

  const handleCreateLink = async () => {
    if (!issue || !linkTargetId || linkBusy) return;
    setLinkBusy(true);
    try {
      const created = await issueApi.createIssueLink(issue.id, Number(linkTargetId), linkType);
      setLinks(prev => [created, ...prev]);
      setLinkTargetId('');
      addToast('success', t('issues.linkAdded'));
    } catch (error) {
      console.error('Failed to create issue link:', error);
      addToast('error', t('issues.linkAddFailed'));
    } finally {
      setLinkBusy(false);
    }
  };

  const handleDeleteLink = async (linkId: number) => {
    if (!issue || linkBusy) return;
    setLinkBusy(true);
    try {
      await issueApi.deleteIssueLink(issue.id, linkId);
      setLinks(prev => prev.filter(link => link.id !== linkId));
      addToast('success', t('issues.linkDeleted'));
    } catch (error) {
      console.error('Failed to delete issue link:', error);
      addToast('error', t('issues.linkDeleteFailed'));
    } finally {
      setLinkBusy(false);
    }
  };

  const handleCreateSubIssue = async () => {
    if (!issue || !issue.teamId || !subIssueTitle.trim() || linkBusy) return;
    setLinkBusy(true);
    try {
      const child = await issueApi.createIssue({
        teamId: issue.teamId,
        projectId: issue.projectId ?? undefined,
        title: subIssueTitle.trim(),
      });
      const created = await issueApi.createIssueLink(issue.id, child.id, 'SUB_ISSUE');
      setLinks(prev => [created, ...prev]);
      setSubIssueTitle('');
      setShowSubIssueForm(false);
      addToast('success', t('issues.subIssueAdded'));
    } catch (error) {
      console.error('Failed to create sub-issue:', error);
      addToast('error', t('issues.subIssueAddFailed'));
    } finally {
      setLinkBusy(false);
    }
  };

  const relationLabel = (link: IssueLinkResponse) => {
    if (link.outgoing) {
      const outgoingLabels: Record<string, string> = {
        RELATED: t('issues.relatedTo'),
        BLOCKED_BY: t('issues.blockedBy'),
        BLOCKS: t('issues.blocks'),
        DUPLICATE_OF: t('issues.duplicateOf'),
        SUB_ISSUE: t('issues.subIssue'),
      };
      return outgoingLabels[link.relationType] || link.relationType;
    }
    const incomingLabels: Record<string, string> = {
      RELATED: t('issues.relatedTo'),
      BLOCKED_BY: t('issues.blocks'),
      BLOCKS: t('issues.blockedBy'),
      DUPLICATE_OF: t('issues.duplicateOf'),
      SUB_ISSUE: t('issues.parentIssue'),
    };
    return incomingLabels[link.relationType] || link.relationType;
  };

  const handleAttachmentUpload = async (file: File | null | undefined) => {
    if (!issue || !file || attachmentBusy) return;
    if (file.size > MAX_ATTACHMENT_SIZE) {
      addToast('error', t('issues.attachTooLarge'));
      if (attachmentInputRef.current) {
        attachmentInputRef.current.value = '';
      }
      return;
    }
    if (attachments.length >= MAX_ATTACHMENTS_PER_ISSUE) {
      addToast('error', t('issues.attachLimitReached'));
      if (attachmentInputRef.current) {
        attachmentInputRef.current.value = '';
      }
      return;
    }
    setAttachmentBusy(true);
    try {
      const created = await issueApi.uploadIssueAttachment(issue.id, file);
      setAttachments(prev => [created, ...prev]);
      addToast('success', t('issues.attachUploaded'));
    } catch (error) {
      console.error('Failed to upload attachment:', error);
      addToast('error', t('issues.attachUploadFailed'));
    } finally {
      setAttachmentBusy(false);
      if (attachmentInputRef.current) {
        attachmentInputRef.current.value = '';
      }
    }
  };

  const handleDownloadAttachment = async (attachment: IssueAttachmentResponse) => {
    if (!issue) return;
    try {
      await issueApi.downloadIssueAttachment(issue.id, attachment.id, attachment.fileName);
    } catch (error) {
      console.error('Failed to download attachment:', error);
      addToast('error', t('issues.attachDownloadFailed'));
    }
  };

  const handleDeleteAttachment = async (attachmentId: number) => {
    if (!issue || attachmentBusy) return;
    if (!window.confirm(t('issues.attachDeleteConfirm'))) return;
    setAttachmentBusy(true);
    try {
      await issueApi.deleteIssueAttachment(issue.id, attachmentId);
      setAttachments(prev => prev.filter(item => item.id !== attachmentId));
      addToast('success', t('issues.attachDeleted'));
    } catch (error) {
      console.error('Failed to delete attachment:', error);
      addToast('error', t('issues.attachDeleteFailed'));
    } finally {
      setAttachmentBusy(false);
    }
  };

  const toggleIssueLabel = async (labelId: number) => {
    if (!issue || labelBusy) return;
    const selected = issueLabels.some(label => label.id === labelId);
    setLabelBusy(true);
    try {
      if (selected) {
        await issueApi.removeIssueLabel(issue.id, labelId);
        setIssueLabels(prev => prev.filter(label => label.id !== labelId));
      } else {
        await issueApi.addIssueLabel(issue.id, labelId);
        const added = allLabels.find(label => label.id === labelId);
        if (added) {
          setIssueLabels(prev => [...prev, added]);
        }
      }
    } catch (error) {
      console.error('Failed to toggle issue label:', error);
      addToast('error', error instanceof Error ? error.message : t('common.saveFailed'));
    } finally {
      setLabelBusy(false);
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
    if (commentContent.length > MAX_COMMENT_LENGTH) {
      addToast('error', t('issues.commentTooLong'));
      return;
    }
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

  const canManageComment = (comment: IssueCommentResponse) => !!user && (
    comment.userId === Number(user.id) || user.role === 'ADMIN'
  );

  const startEditComment = (comment: IssueCommentResponse) => {
    setEditingCommentId(comment.id);
    setEditingCommentContent(comment.content);
  };

  const cancelEditComment = () => {
    setEditingCommentId(null);
    setEditingCommentContent('');
  };

  const handleSaveComment = async () => {
    if (!issue || editingCommentId === null || commentBusyId !== null || !valueHasContent(editingCommentContent)) return;
    if (editingCommentContent.length > MAX_COMMENT_LENGTH) {
      addToast('error', t('issues.commentTooLong'));
      return;
    }
    setCommentBusyId(editingCommentId);
    try {
      const updated = await issueApi.updateIssueComment(issue.id, editingCommentId, editingCommentContent);
      setComments(prev => prev.map(comment => comment.id === updated.id ? updated : comment));
      cancelEditComment();
      addToast('success', t('issues.commentUpdated'));
    } catch (error) {
      console.error('Failed to update comment:', error);
      addToast('error', t('issues.commentUpdateFailed'));
    } finally {
      setCommentBusyId(null);
    }
  };

  const handleDeleteComment = async (commentId: number) => {
    if (!issue || commentBusyId !== null) return;
    if (!window.confirm(t('issues.commentDeleteConfirm'))) return;
    setCommentBusyId(commentId);
    try {
      await issueApi.deleteIssueComment(issue.id, commentId);
      setComments(prev => prev.filter(comment => comment.id !== commentId));
      if (editingCommentId === commentId) {
        cancelEditComment();
      }
      addToast('success', t('issues.commentDeleted'));
    } catch (error) {
      console.error('Failed to delete comment:', error);
      addToast('error', t('issues.commentDeleteFailed'));
    } finally {
      setCommentBusyId(null);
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
    fetchChanges();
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
      fetchChanges();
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

  const handleDueDateChange = async (value: string) => {
    if (!issue) return;
    const current = issue.dueDate ?? '';
    if (current === value) return;
    try {
      await applyIssueUpdate(value ? { dueDate: value } : { clearDueDate: true });
    } catch (error) {
      console.error('Failed to update due date:', error);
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

  const formatChangeValue = (field: string, value: string | null) => {
    if (value === null || value === '') return null;
    if (field === 'statusId') {
      const status = statuses.find(item => String(item.id) === value);
      return status ? status.name : value;
    }
    if (field === 'priorityId') {
      const config = priorityConfig[Number(value)];
      return config ? config.label : value;
    }
    return value;
  };

  const renderChangeText = (change: IssueChangeLogResponse) => {
    const fieldKey = `issues.field${change.fieldChanged.charAt(0).toUpperCase()}${change.fieldChanged.slice(1)}`;
    const fieldLabel = t(fieldKey);
    const oldValue = formatChangeValue(change.fieldChanged, change.oldValue);
    const newValue = formatChangeValue(change.fieldChanged, change.newValue);
    const user = change.userName || t('common.unknown');
    if (oldValue && newValue) {
      return t('issues.changeFromTo', { user, field: fieldLabel, old: oldValue, new: newValue });
    }
    if (newValue) {
      return t('issues.changeSet', { user, field: fieldLabel, value: newValue });
    }
    if (oldValue) {
      return t('issues.changeCleared', { user, field: fieldLabel });
    }
    return t('issues.changeFieldUpdated', { user, field: fieldLabel });
  };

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
                    maxLength={255}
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
                      ref={descriptionViewRef}
                      className="rte-view min-h-[60px] cursor-pointer hover:text-gray-800"
                      onClick={(e) => handleStartEdit('description', issue.description || '', e)}
                      dangerouslySetInnerHTML={{ __html: valueHasContent(issue.description) ? htmlForReadOnlyView(issue.description) : `<p class="text-gray-400 text-sm">${t('issues.descriptionPlaceholder')}</p>` }}
                    />
                  )}
                </div>
                {/* Action Icons */}
                <div className="flex items-center gap-4 mt-2">
                  <div className="relative issue-reaction-picker">
                    <button
                      onClick={() => setShowReactionPicker(value => !value)}
                      disabled={reactionBusy}
                      className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 transition-colors disabled:opacity-40"
                      data-testid="toggle-reaction-picker"
                    >
                      <Smile className="w-4 h-4" />
                      <span className="text-xs">{t('issues.addReaction')}</span>
                    </button>
                    {showReactionPicker && (
                      <div className="absolute left-0 top-full mt-1 z-50 bg-white border border-gray-200 rounded-lg shadow-lg p-1.5 flex gap-1">
                        {['👍', '❤️', '😄', '🎉', '👀', '🚀'].map(emoji => (
                          <button
                            key={emoji}
                            onClick={() => handleToggleReaction(emoji)}
                            disabled={reactionBusy}
                            className="text-lg leading-none hover:scale-110 transition-transform disabled:opacity-40"
                            data-testid={`reaction-option-${emoji}`}
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {Object.entries(reactionSummary).map(([emoji, summary]) => (
                    <button
                      key={emoji}
                      onClick={() => handleToggleReaction(emoji)}
                      disabled={reactionBusy}
                      className={`flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-xs transition-colors disabled:opacity-40 ${
                        summary.mine
                          ? 'border-blue-400 bg-blue-50 text-blue-700'
                          : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                      }`}
                      data-testid={`reaction-chip-${emoji}`}
                    >
                      <span>{emoji}</span>
                      <span>{summary.count}</span>
                    </button>
                  ))}
                  <input
                    ref={attachmentInputRef}
                    type="file"
                    className="hidden"
                    onChange={(e) => handleAttachmentUpload(e.target.files?.[0])}
                    data-testid="issue-attachment-input"
                  />
                  <button
                    onClick={() => attachmentInputRef.current?.click()}
                    disabled={attachmentBusy}
                    className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <Paperclip className="w-4 h-4" />
                    <span className="text-xs">{t('issues.attachFiles')}</span>
                  </button>
                </div>
              </div>

              {/* Add Sub-Issues */}
              <div className="space-y-2">
                <button
                  onClick={() => setShowSubIssueForm(value => !value)}
                  className="flex items-center gap-1 text-sm text-gray-600 hover:text-gray-800 hover:bg-gray-100 rounded transition-colors"
                  data-testid="toggle-sub-issue-form"
                >
                  <Plus className="w-4 h-4" />
                  <span>{t('issues.addSubIssues')}</span>
                </button>
                {showSubIssueForm && (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={subIssueTitle}
                      onChange={(e) => setSubIssueTitle(e.target.value)}
                      placeholder={t('issues.subIssuePlaceholder')}
                      className="flex-1 text-xs text-gray-700 border border-gray-200 rounded px-2 py-1.5 focus:outline-none focus:border-gray-300"
                      data-testid="sub-issue-title-input"
                    />
                    <button
                      onClick={handleCreateSubIssue}
                      disabled={linkBusy || !subIssueTitle.trim()}
                      className="text-xs text-gray-600 hover:text-gray-900 disabled:text-gray-300 disabled:cursor-not-allowed"
                      data-testid="create-sub-issue-button"
                    >
                      {t('common.add')}
                    </button>
                  </div>
                )}
              </div>

              {/* Relation Dropdowns */}
              <div className="flex items-center gap-2">
                <select
                  value={linkType}
                  onChange={(e) => setLinkType(e.target.value)}
                  className="text-xs text-gray-700 border border-gray-200 rounded px-2 py-1.5 focus:outline-none focus:border-gray-300"
                  data-testid="link-type-select"
                >
                  <option value="RELATED">{t('issues.relatedTo')}</option>
                  <option value="BLOCKED_BY">{t('issues.blockedBy')}</option>
                  <option value="DUPLICATE_OF">{t('issues.duplicateOf')}</option>
                  <option value="SUB_ISSUE">{t('issues.subIssue')}</option>
                </select>
                <select
                  value={linkTargetId}
                  onChange={(e) => setLinkTargetId(e.target.value)}
                  className="flex-1 min-w-0 text-xs text-gray-700 border border-gray-200 rounded px-2 py-1.5 focus:outline-none focus:border-gray-300"
                  data-testid="link-target-select"
                >
                  <option value="">{t('issues.searchIssues')}</option>
                  {allIssues
                    .filter(candidate => candidate.id !== issue.id)
                    .map(candidate => (
                      <option key={candidate.id} value={candidate.id}>
                        {candidate.teamIdentifier && candidate.teamIssueNumber != null
                          ? `${candidate.teamIdentifier}-${candidate.teamIssueNumber}`
                          : `#${candidate.id}`} - {candidate.title}
                      </option>
                    ))}
                </select>
                <button
                  onClick={handleCreateLink}
                  disabled={linkBusy || !linkTargetId}
                  className="text-gray-500 hover:text-gray-700 disabled:text-gray-300 disabled:cursor-not-allowed"
                  title={t('issues.addLink')}
                  data-testid="create-link-button"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {/* Existing Relations */}
              {links.length > 0 && (
                <div className="space-y-1">
                  {links.map(link => (
                    <div
                      key={link.id}
                      className="flex items-center justify-between gap-2 text-xs"
                      data-testid={`issue-link-${link.id}`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-gray-400 flex-shrink-0">{relationLabel(link)}</span>
                        <a
                          href={`/issues/${link.issueId}`}
                          className="truncate text-gray-700 hover:underline"
                        >
                          {link.issueKey ? `${link.issueKey} ` : ''}{link.issueTitle || ''}
                        </a>
                      </div>
                      <button
                        onClick={() => handleDeleteLink(link.id)}
                        disabled={linkBusy}
                        className="text-gray-400 hover:text-red-500 disabled:opacity-40 flex-shrink-0"
                        title={t('common.delete')}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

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
                              {editingCommentId === comment.id ? (
                                <div className="ml-auto flex items-center gap-2">
                                  <button
                                    onClick={handleSaveComment}
                                    disabled={commentBusyId === comment.id || !valueHasContent(editingCommentContent)}
                                    className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                    title={t('common.save')}
                                    data-testid={`save-comment-${comment.id}`}
                                  >
                                    <Check className="w-4 h-4" />
                                  </button>
                                  <button
                                    onClick={cancelEditComment}
                                    className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 transition-colors"
                                    title={t('common.cancel')}
                                    data-testid={`cancel-comment-${comment.id}`}
                                  >
                                    <X className="w-4 h-4" />
                                  </button>
                                </div>
                              ) : canManageComment(comment) ? (
                                <div className="ml-auto flex items-center gap-2">
                                  <button
                                    onClick={() => startEditComment(comment)}
                                    disabled={commentBusyId === comment.id}
                                    className="text-gray-400 hover:text-gray-600 transition-colors disabled:opacity-40"
                                    title={t('common.edit')}
                                    data-testid={`edit-comment-${comment.id}`}
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    onClick={() => handleDeleteComment(comment.id)}
                                    disabled={commentBusyId === comment.id}
                                    className="text-gray-400 hover:text-red-500 transition-colors disabled:opacity-40"
                                    title={t('common.delete')}
                                    data-testid={`delete-comment-${comment.id}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : null}
                            </div>
                            {editingCommentId === comment.id ? (
                              <div className="mt-1 border border-gray-200 rounded-lg focus-within:border-gray-400">
                                <RichTextEditor
                                  value={editingCommentContent}
                                  onChange={setEditingCommentContent}
                                  className="border-0"
                                  style={{ minHeight: '48px' }}
                                  showToolbar={false}
                                  enableDragHandle={false}
                                  data-testid={`edit-comment-editor-${comment.id}`}
                                />
                              </div>
                            ) : (
                              <div
                                className="rte-view text-sm text-gray-700 mt-1"
                                dangerouslySetInnerHTML={{ __html: comment.content }}
                              />
                            )}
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

                      {/* Due Date */}
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-gray-500">{t('common.dueDate')}</span>
                        <input
                          type="date"
                          value={issue.dueDate ?? ''}
                          onChange={(e) => handleDueDateChange(e.target.value)}
                          className="text-xs text-gray-700 bg-transparent border-none outline-none cursor-pointer"
                          data-testid="issue-due-date"
                        />
                      </div>

                      {/* Labels */}
                      <div className="flex items-start justify-between">
                        <span className="text-xs text-gray-500 mt-1">{t('common.labels')}</span>
                        <div className="flex flex-col items-end gap-1">
                          <div className="flex flex-wrap items-center justify-end gap-1">
                            {issueLabels.length === 0 && (
                              <span className="text-xs text-gray-400">{t('issues.noLabels')}</span>
                            )}
                            {issueLabels.map(label => (
                              <span
                                key={label.id}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-white"
                                style={{ backgroundColor: label.color || '#6b7280' }}
                              >
                                {label.name}
                                <button
                                  type="button"
                                  onClick={() => toggleIssueLabel(label.id)}
                                  disabled={labelBusy}
                                  className="hover:opacity-70 disabled:cursor-not-allowed"
                                  title={t('common.delete')}
                                >
                                  <X className="w-2.5 h-2.5" />
                                </button>
                              </span>
                            ))}
                          </div>
                          <div className="relative issue-label-dropdown">
                            <button
                              type="button"
                              onClick={() => {
                                setLabelSearch('');
                                setShowLabelDropdown(!showLabelDropdown);
                              }}
                              className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700"
                            >
                              <Plus className="w-3 h-3" />
                              {t('issues.addLabel')}
                            </button>
                            {showLabelDropdown && (
                              <div className="absolute right-0 top-full mt-1 w-44 bg-white border border-gray-200 rounded-lg shadow-lg z-50">
                                <div className="p-1.5 border-b border-gray-100">
                                  <input
                                    type="text"
                                    placeholder={t('issues.labelSearchPlaceholder')}
                                    value={labelSearch}
                                    onChange={(e) => setLabelSearch(e.target.value)}
                                    className="w-full px-2 py-1 text-xs border border-gray-200 rounded focus:outline-none focus:border-blue-400"
                                    autoFocus
                                  />
                                </div>
                                <div className="max-h-40 overflow-y-auto py-1">
                                  {allLabels
                                    .filter(label => label.name.toLowerCase().includes(labelSearch.toLowerCase()))
                                    .map(label => {
                                      const selected = issueLabels.some(item => item.id === label.id);
                                      return (
                                        <button
                                          key={label.id}
                                          type="button"
                                          onClick={() => toggleIssueLabel(label.id)}
                                          disabled={labelBusy}
                                          className="w-full flex items-center justify-between px-3 py-1.5 text-xs hover:bg-gray-100 disabled:cursor-not-allowed"
                                        >
                                          <span className="flex items-center gap-1.5">
                                            <span
                                              className="inline-block w-2.5 h-2.5 rounded-full"
                                              style={{ backgroundColor: label.color || '#6b7280' }}
                                            />
                                            {label.name}
                                          </span>
                                          {selected && <Check className="w-3 h-3 text-gray-600" />}
                                        </button>
                                      );
                                    })}
                                  {allLabels.filter(label => label.name.toLowerCase().includes(labelSearch.toLowerCase())).length === 0 && (
                                    <div className="px-3 py-1.5 text-xs text-gray-400">{t('common.none')}</div>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Attachments Card */}
                <div className="bg-white rounded-lg border border-gray-200">
                  <div className="flex items-center justify-between px-4 py-3">
                    <span className="text-sm font-medium text-gray-800">{t('issues.attachments')}</span>
                    <button
                      type="button"
                      onClick={() => attachmentInputRef.current?.click()}
                      disabled={attachmentBusy}
                      className="text-gray-400 hover:text-gray-600 disabled:opacity-40"
                      title={t('issues.attachFiles')}
                      data-testid="upload-attachment-button"
                    >
                      <Paperclip className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="px-4 pb-4 space-y-2">
                    {attachments.length === 0 ? (
                      <p className="text-xs text-gray-400">{t('issues.noAttachments')}</p>
                    ) : (
                      attachments.map(attachment => (
                        <div
                          key={attachment.id}
                          className="flex items-center justify-between gap-2"
                          data-testid={`attachment-${attachment.id}`}
                        >
                          <button
                            type="button"
                            onClick={() => handleDownloadAttachment(attachment)}
                            className="flex items-center gap-1.5 text-xs text-gray-700 hover:text-gray-900 min-w-0"
                            title={t('issues.attachDownload')}
                          >
                            <Download className="w-3.5 h-3.5 flex-shrink-0" />
                            <span className="truncate">{attachment.fileName}</span>
                          </button>
                          {!!user && (attachment.uploadedBy === Number(user.id) || user.role === 'ADMIN') && (
                            <button
                              type="button"
                              onClick={() => handleDeleteAttachment(attachment.id)}
                              disabled={attachmentBusy}
                              className="text-gray-400 hover:text-red-500 disabled:opacity-40"
                              title={t('common.delete')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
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
                      {changes.length === 0 ? (
                        <div className="text-sm text-gray-500 text-center py-8">
                          {t('common.noUpdates')}
                        </div>
                      ) : (
                        <div className="space-y-3 pt-1">
                          {changes.map(change => (
                            <div key={change.id} className="text-xs text-gray-600 leading-5">
                              <span>{renderChangeText(change)}</span>
                              <div className="text-[11px] text-gray-400 mt-0.5">
                                {new Date(change.timestamp).toLocaleDateString(dateLocale, {
                                  year: 'numeric',
                                  month: 'short',
                                  day: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit'
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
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
