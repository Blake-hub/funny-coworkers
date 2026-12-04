import { useEffect, useState, useRef } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import Layout from '@/components/Layout/Layout';
import RichTextEditor, { valueHasContent } from '@/components/RichTextEditor';
import { projectApi, milestoneApi, userApi, issueApi, issueStatusApi, type ProjectResponse, type MilestoneResponse, type UserResponse, type LabelResponse, type IssueResponse, type IssueStatusResponse } from '@/services/api';
import { ArrowLeft, Check, X, ChevronLeft, ChevronRight, Calendar, Users, Tag, Clock, Play, AlertCircle, Minus, ArrowUp, ArrowDown, AlertTriangle, Plus, ChevronDown, Save, Inbox, Pencil } from 'lucide-react';
import type { GetServerSidePropsContext, GetServerSidePropsResult } from 'next';

export async function getServerSideProps(context: GetServerSidePropsContext): Promise<GetServerSidePropsResult<{ projectId: string }>> {
  const token = context.req.cookies['pmis-token'];
  
  if (!token) {
    return {
      redirect: {
        destination: '/login',
        permanent: false,
      },
    };
  }

  return {
    props: {
      projectId: context.params?.id as string || '',
    },
  };
}

// The editor appends an empty paragraph after a trailing table so the caret can be
// placed below it. The stored HTML does not contain that paragraph, so the read-only
// view needs the same trailing line to keep the container height identical.
function htmlForReadOnlyView(html: string) {
  return /<\/table>\s*$/i.test(html) ? `${html}<p></p>` : html;
}

export default function ProjectDetail({ projectId }: { projectId: string }) {
  const router = useRouter();
  const { t } = useTranslation();
  const { isAuthenticated, loading: authLoading } = useAuth();
  const { addToast } = useToast();

  const activeTab = router.isReady && router.query.tab === 'issues' ? 'issues' : 'overview';
  const [projectIssues, setProjectIssues] = useState<IssueResponse[]>([]);
  const [issueStatuses, setIssueStatuses] = useState<IssueStatusResponse[]>([]);
  const [issuesLoading, setIssuesLoading] = useState(false);
  
  const [project, setProject] = useState<ProjectResponse | null>(null);
  const [milestones, setMilestones] = useState<MilestoneResponse[]>([]);
  const [users, setUsers] = useState<UserResponse[]>([]);
  const [allLabels, setAllLabels] = useState<LabelResponse[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  
  const [isRightPanelCollapsed, setIsRightPanelCollapsed] = useState(false);
  const [cardExpandedStates, setCardExpandedStates] = useState({
    properties: true,
    progress: true,
    updates: true,
  });
  
  const [editingField, setEditingField] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [editingProperty, setEditingProperty] = useState<string | null>(null);
  const [personSearch, setPersonSearch] = useState('');
  const [clickCoords, setClickCoords] = useState<{ x: number; y: number } | null>(null);
  
  const [showMilestoneForm, setShowMilestoneForm] = useState(false);
  const [newMilestone, setNewMilestone] = useState({ name: '', description: '', dueDate: '' });
  const [editingMilestone, setEditingMilestone] = useState<MilestoneResponse | null>(null);
  
  const [showLabelMenu, setShowLabelMenu] = useState(false);
  const [labelMenuPosition, setLabelMenuPosition] = useState({ x: 0, y: 0 });
  const [labelSearchText, setLabelSearchText] = useState('');
  const [newLabelName, setNewLabelName] = useState('');
  const [selectedLabelColor, setSelectedLabelColor] = useState('#007bff');
  const [isColorMode, setIsColorMode] = useState(false);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.push('/login');
    }
  }, [isAuthenticated, authLoading, router]);

  useEffect(() => {
    if (!authLoading && isAuthenticated) {
      fetchProject();
      fetchUsers();
      fetchLabels();
    }
  }, [projectId, authLoading, isAuthenticated]);

  useEffect(() => {
    if (activeTab !== 'issues' || authLoading || !isAuthenticated) return;
    let cancelled = false;
    setIssuesLoading(true);
    Promise.all([
      issueApi.getAllIssues(Number(projectId)),
      issueStatusApi.getActiveStatuses(),
    ])
      .then(([issues, statuses]) => {
        if (!cancelled) {
          setProjectIssues(issues);
          setIssueStatuses(statuses);
        }
      })
      .catch((error) => {
        console.error('Failed to fetch project issues:', error);
      })
      .finally(() => {
        if (!cancelled) setIssuesLoading(false);
      });
    return () => { cancelled = true; };
  }, [activeTab, projectId, authLoading, isAuthenticated]);

  const switchTab = (tab: 'overview' | 'issues') => {
    router.push(
      { pathname: router.pathname, query: { ...router.query, tab } },
      undefined,
      { shallow: true }
    );
  };

  const formatIssueKey = (issue: IssueResponse) => (
    issue.teamIdentifier && issue.teamIssueNumber != null
      ? `${issue.teamIdentifier}-${issue.teamIssueNumber}`
      : String(issue.id)
  );

  const resolveStatusName = (statusId: number) => (
    issueStatuses.find(status => status.id === statusId)?.name || ''
  );

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      const isInsideDropdown = target.closest('.property-dropdown');
      const isInsideLabelMenu = target.closest('.label-menu');
      if (!isInsideDropdown && editingProperty) {
        setEditingProperty(null);
      }
      if (!isInsideLabelMenu && showLabelMenu) {
        setShowLabelMenu(false);
        setLabelSearchText('');
        setIsColorMode(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [editingProperty, showLabelMenu]);

  const fetchProject = async () => {
    try {
      setIsLoading(true);
      const data = await projectApi.getProjectById(parseInt(projectId));
      setProject(data);
      setMilestones(data.milestones);
    } catch (error) {
      console.error('Failed to fetch project:', error);
      if (error instanceof Error) {
        addToast('error', error.message);
      }
    } finally {
      setIsLoading(false);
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

  const fetchLabels = async () => {
    try {
      const { labelApi } = await import('@/services/api');
      const data = await labelApi.getAllLabels();
      setAllLabels(data);
    } catch (error) {
      console.error('Failed to fetch labels:', error);
    }
  };

  const projectStatusOptions = [
    { id: 'backlog', label: t('projects.statusBacklog'), value: 1, icon: Inbox },
    { id: 'planned', label: t('projects.statusPlanned'), value: 2, icon: Clock },
    { id: 'in_progress', label: t('projects.statusInProcess'), value: 3, icon: Play },
    { id: 'completed', label: t('projects.statusCompleted'), value: 4, icon: Check },
    { id: 'canceled', label: t('projects.statusCanceled'), value: 5, icon: AlertCircle },
  ];

  const projectPriorityOptions = [
    { id: 'no_priority', label: t('common.priorityNone'), value: 0, icon: Minus },
    { id: 'urgent', label: t('common.priorityUrgent'), value: 1, icon: AlertTriangle },
    { id: 'high', label: t('common.priorityHigh'), value: 2, icon: ArrowUp },
    { id: 'medium', label: t('common.priorityMedium'), value: 3, icon: Minus },
    { id: 'low', label: t('common.priorityLow'), value: 4, icon: ArrowDown },
  ];

  const getStatusLabel = (status: number) => {
    return projectStatusOptions.find(s => s.value === status)?.label || t('common.unknown');
  };

  const getPriorityLabel = (priority: number) => {
    return projectPriorityOptions.find(p => p.value === priority)?.label || t('common.unknown');
  };

  const getStatusIcon = (status: number) => {
    const option = projectStatusOptions.find(s => s.value === status);
    if (option) {
      const Icon = option.icon;
      return <Icon className="w-3 h-3" />;
    }
    return null;
  };

  const getPriorityIcon = (priority: number) => {
    const option = projectPriorityOptions.find(p => p.value === priority);
    if (option) {
      const Icon = option.icon;
      return <Icon className="w-3 h-3" />;
    }
    return null;
  };

  const toggleCard = (cardName: 'properties' | 'progress' | 'updates') => {
    setCardExpandedStates(prev => ({
      ...prev,
      [cardName]: !prev[cardName],
    }));
  };

  const handleStartEdit = (field: string, value: string, e?: React.MouseEvent) => {
    setEditingField(field);
    setEditValue(value);
    setClickCoords(e ? { x: e.clientX, y: e.clientY } : null);
  };

  const handleSaveEdit = async () => {
    if (!project || !editingField) return;

    const originalValue = (project as unknown as Record<string, string | undefined>)[editingField] ?? '';
    if (originalValue === editValue) {
      setEditingField(null);
      setEditValue('');
      return;
    }

    try {
      const updateData: Record<string, string> = {};
      updateData[editingField] = editValue;
      
      await projectApi.updateProject(project.id, updateData);
      setProject(prev => prev ? { ...prev, [editingField]: editValue } : null);
      addToast('success', t('common.changesSaved'));
    } catch (error) {
      console.error('Failed to update project:', error);
      if (error instanceof Error) {
        addToast('error', error.message);
      }
    } finally {
      setEditingField(null);
      setEditValue('');
    }
  };

  const handleCancelEdit = () => {
    setEditingField(null);
    setEditValue('');
  };

  const handleUpdateProperty = async (field: string, value: number | string | null) => {
    if (!project) return;

    const currentValue = (project as unknown as Record<string, unknown>)[field];
    if (currentValue === value) {
      setEditingProperty(null);
      return;
    }

    try {
      await projectApi.updateProject(project.id, { [field]: value });
      
      if (field === 'leaderId' && typeof value === 'number') {
        const selectedUser = users.find(u => u.id === value);
        setProject(prev => prev ? { 
          ...prev, 
          leaderId: value, 
          leaderName: selectedUser?.name || '' 
        } : null);
      } else {
        setProject(prev => prev ? { ...prev, [field]: value } : null);
      }
      
      setEditingProperty(null);
      addToast('success', t('common.changesSaved'));
    } catch (error) {
      console.error('Failed to update project:', error);
      if (error instanceof Error) {
        addToast('error', error.message);
      }
    }
  };

  const handleAddMilestone = async () => {
    if (!newMilestone.name.trim()) {
      addToast('error', t('projects.milestoneNameRequired'));
      return;
    }

    try {
      const result = await milestoneApi.createMilestone(parseInt(projectId), {
        name: newMilestone.name,
        description: newMilestone.description,
        dueDate: newMilestone.dueDate || undefined,
      });
      setMilestones(prev => [...prev, result]);
      setShowMilestoneForm(false);
      setNewMilestone({ name: '', description: '', dueDate: '' });
      addToast('success', t('projects.milestoneAdded'));
    } catch (error) {
      console.error('Failed to create milestone:', error);
      if (error instanceof Error) {
        addToast('error', error.message);
      }
    }
  };

  const handleUpdateMilestone = async () => {
    if (!editingMilestone || !editingMilestone.name.trim()) {
      addToast('error', t('projects.milestoneNameRequired'));
      return;
    }

    try {
      const result = await milestoneApi.updateMilestone(
        parseInt(projectId),
        editingMilestone.id,
        {
          name: editingMilestone.name,
          description: editingMilestone.description,
          dueDate: editingMilestone.dueDate || undefined,
        }
      );
      setMilestones(prev => prev.map(m => m.id === result.id ? result : m));
      setEditingMilestone(null);
      addToast('success', t('projects.milestoneUpdated'));
    } catch (error) {
      console.error('Failed to update milestone:', error);
      if (error instanceof Error) {
        addToast('error', error.message);
      }
    }
  };

  const handleDeleteMilestone = async (milestoneId: number) => {
    try {
      await milestoneApi.deleteMilestone(parseInt(projectId), milestoneId);
      setMilestones(prev => prev.filter(m => m.id !== milestoneId));
      addToast('success', t('projects.milestoneDeleted'));
    } catch (error) {
      console.error('Failed to delete milestone:', error);
      if (error instanceof Error) {
        addToast('error', error.message);
      }
    }
  };

  const handleToggleMilestoneComplete = async (milestone: MilestoneResponse) => {
    try {
      const result = await milestoneApi.completeMilestone(parseInt(projectId), milestone.id);
      setMilestones(prev => prev.map(m => m.id === result.id ? result : m));
      fetchProject();
    } catch (error) {
      console.error('Failed to update milestone:', error);
      if (error instanceof Error) {
        addToast('error', error.message);
      }
    }
  };

  const handleOpenLabelMenu = (event: React.MouseEvent) => {
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    setLabelMenuPosition({
      x: rect.left,
      y: rect.bottom + 4
    });
    setShowLabelMenu(true);
    setLabelSearchText('');
    setIsColorMode(false);
  };

  const handleSelectLabel = async (label: LabelResponse) => {
    try {
      await projectApi.assignLabel(parseInt(projectId), label.id);
      fetchProject();
    } catch (assignError) {
      console.warn('Failed to assign label via API, adding locally:', assignError);
      setProject(prev => prev ? {
        ...prev,
        labels: [...prev.labels, label]
      } : null);
    }
    setShowLabelMenu(false);
    setLabelSearchText('');
    addToast('success', t('projects.labelAdded'));
  };

  const handleCreateNewLabel = () => {
    if (!labelSearchText.trim()) {
      addToast('error', t('projects.labelNameRequired'));
      return;
    }
    setNewLabelName(labelSearchText);
    setIsColorMode(true);
    setLabelSearchText('');
  };

  const handleSelectColorAndCreate = async (color: string) => {
    if (!newLabelName.trim()) {
      addToast('error', t('projects.labelNameRequired'));
      return;
    }

    try {
      const { labelApi } = await import('@/services/api');
      const newLabel = await labelApi.createLabel({ 
        name: newLabelName, 
        color: color 
      });
      setAllLabels(prev => [...prev, newLabel]);
      
      try {
        await projectApi.assignLabel(parseInt(projectId), newLabel.id);
        fetchProject();
      } catch (assignError) {
        console.warn('Failed to assign label via API, adding locally:', assignError);
        setProject(prev => prev ? {
          ...prev,
          labels: [...prev.labels, newLabel]
        } : null);
      }
      
      setShowLabelMenu(false);
      setLabelSearchText('');
      setNewLabelName('');
      setIsColorMode(false);
      addToast('success', t('projects.labelCreated'));
    } catch (error) {
      console.error('Failed to create label:', error);
      if (error instanceof Error) {
        addToast('error', error.message);
      }
    }
  };

  const filteredLabels = allLabels.filter(label => 
    !project?.labels.some(l => l.id === label.id) &&
    label.name.toLowerCase().includes(labelSearchText.toLowerCase())
  );

  const labelColors = [
    '#007bff', '#6610f2', '#6f42c1', '#e83e8c', '#dc3545',
    '#fd7e14', '#ffc107', '#28a745', '#20c997', '#17a2b8',
    '#6c757d', '#343a40'
  ];

  const colorNames: Record<string, string> = {
    '#007bff': 'Blue',
    '#6610f2': 'Indigo',
    '#6f42c1': 'Purple',
    '#e83e8c': 'Pink',
    '#dc3545': 'Red',
    '#fd7e14': 'Orange',
    '#ffc107': 'Yellow',
    '#28a745': 'Green',
    '#20c997': 'Teal',
    '#17a2b8': 'Cyan',
    '#6c757d': 'Gray',
    '#343a40': 'Dark'
  };

  const completedMilestones = milestones.filter(m => m.completed).length;
  const progressPercent = milestones.length > 0 ? Math.round((completedMilestones / milestones.length) * 100) : 0;

  if (authLoading || isLoading || !project) {
    return (
      <Layout>
        <div className="flex items-center justify-center h-full">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-600"></div>
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="h-full flex flex-col">
        {/* Header Bar */}
        <div className="sticky top-0 z-10 bg-white border-b border-gray-200 px-6 py-2 flex items-center justify-between">
          <button
            onClick={() => router.push('/projects')}
            className="flex items-center gap-1 text-gray-600 hover:text-gray-800 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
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

        {/* Tabs */}
        <div className="bg-white border-b border-gray-200 px-8 flex items-center gap-4">
          <button
            onClick={() => switchTab('overview')}
            className={`py-2 text-sm transition-colors ${
              activeTab === 'overview'
                ? 'text-gray-900 font-medium border-b-2 border-gray-700'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {t('projects.tabOverview')}
          </button>
          <button
            onClick={() => switchTab('issues')}
            className={`py-2 text-sm transition-colors ${
              activeTab === 'issues'
                ? 'text-gray-900 font-medium border-b-2 border-gray-700'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {t('projects.tabIssues')}
          </button>
        </div>

        {activeTab === 'issues' && (
          <div className="flex-1 overflow-y-auto">
            <div className="px-8 py-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-medium text-gray-800">
                  {t('projects.projectIssuesTitle')}
                </h3>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => router.push(`/issues?projectId=${projectId}`)}
                    className="text-xs text-gray-500 hover:text-gray-800 transition-colors"
                  >
                    {t('projects.viewIssueBoard')}
                  </button>
                  <button
                    onClick={() => router.push(`/issues?projectId=${projectId}&create=1`)}
                    className="flex items-center gap-1 px-2.5 py-1.5 text-xs bg-gray-700 text-white rounded hover:bg-gray-800 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t('projects.createIssue')}
                  </button>
                </div>
              </div>

              {issuesLoading ? (
                <div className="flex items-center justify-center h-40">
                  <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-gray-600"></div>
                </div>
              ) : projectIssues.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-40 text-gray-400">
                  <Inbox className="w-6 h-6 mb-2" />
                  <span className="text-sm">{t('projects.projectIssuesEmpty')}</span>
                </div>
              ) : (
                <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 text-xs text-gray-500">
                      <tr>
                        <th className="text-left px-4 py-2 font-medium">{t('projects.issueColumnKey')}</th>
                        <th className="text-left px-4 py-2 font-medium">{t('projects.issueColumnTitle')}</th>
                        <th className="text-left px-4 py-2 font-medium">{t('projects.issueColumnStatus')}</th>
                        <th className="text-left px-4 py-2 font-medium">{t('projects.issueColumnAssignee')}</th>
                        <th className="text-right px-4 py-2 font-medium">{t('projects.issueColumnUpdated')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {projectIssues.map(issue => (
                        <tr
                          key={issue.id}
                          onClick={() => router.push(`/issues/${formatIssueKey(issue)}`)}
                          className="border-t border-gray-100 hover:bg-gray-50 cursor-pointer"
                        >
                          <td className="px-4 py-2 text-xs text-gray-500">{formatIssueKey(issue)}</td>
                          <td className="px-4 py-2 text-gray-800">{issue.title}</td>
                          <td className="px-4 py-2 text-xs text-gray-600">{resolveStatusName(issue.statusId)}</td>
                          <td className="px-4 py-2 text-xs text-gray-600">{issue.assigneeName || '—'}</td>
                          <td className="px-4 py-2 text-xs text-gray-400 text-right">
                            {new Date(issue.updatedAt).toLocaleDateString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Content Area */}
        <div className={`flex-1 flex overflow-hidden ${activeTab === 'issues' ? 'hidden' : ''}`}>
          {/* Left Panel - 70% Width */}
          <div className={`flex-1 overflow-y-auto transition-all duration-300 ${isRightPanelCollapsed ? 'w-full' : 'w-[70%]'}`}>
            <div className="px-8 py-6 space-y-4">
              {/* Project Name */}
              <div>
                {editingField === 'name' ? (
                  <input
                    type="text"
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    onBlur={handleSaveEdit}
                    className="w-full text-base font-semibold border-0 px-0 py-0 focus:ring-0 focus:outline-none bg-transparent"
                    autoFocus
                  />
                ) : (
                  <h2
                    className="text-base font-semibold text-gray-800 cursor-pointer hover:text-gray-600 transition-colors"
                    onClick={() => handleStartEdit('name', project.name)}
                  >
                    {project.name}
                  </h2>
                )}
              </div>

              {/* Summary */}
              <div>
                {editingField === 'summary' ? (
                  <input
                    type="text"
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    onBlur={handleSaveEdit}
                    className="w-full block border-0 px-0 py-0 text-sm leading-5 text-gray-600 focus:ring-0 focus:outline-none bg-transparent"
                    placeholder={t('projects.summaryPlaceholder')}
                    autoFocus
                  />
                ) : (
                  <p
                    className="text-sm text-gray-600 cursor-pointer hover:text-gray-800 transition-colors"
                    onClick={() => handleStartEdit('summary', project.summary)}
                  >
                    {project.summary || t('projects.summaryPlaceholder')}
                  </p>
                )}
              </div>

              {/* Description */}
              <div>
                <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{t('common.description')}</span>
                <div className="min-h-[60px] py-2">
                  {editingField === 'description' ? (
                    <RichTextEditor
                      value={editValue}
                      onChange={(content) => setEditValue(content)}
                      onBlur={() => handleSaveEdit()}
                      placeholder={t('projects.introPlaceholder')}
                      className="border-0"
                      showToolbar={false}
                      enableDragHandle={false}
                      clickCoords={clickCoords}
                    />
                  ) : (
                    <div
                      className="rte-view cursor-pointer hover:text-gray-800 transition-colors min-h-[40px]"
                      onClick={(e) => handleStartEdit('description', project.description, e)}
                      dangerouslySetInnerHTML={{ __html: valueHasContent(project.description) ? htmlForReadOnlyView(project.description) : `<p class="text-gray-400 text-sm">${t('projects.introPlaceholder')}</p>` }}
                    />
                  )}
                </div>
              </div>

              {/* Milestones */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">{t('projects.milestone')}</span>
                </div>

                {/* Milestone List */}
                <div className="space-y-2">
                  {milestones.length === 0 ? (
                    <div className="text-sm text-gray-500 py-4">{t('projects.noMilestones')}</div>
                  ) : (
                    milestones.map((milestone) => {
                      if (editingMilestone?.id === milestone.id) {
                        return (
                          <div key={milestone.id} className="bg-gray-50 rounded-lg p-4 space-y-3">
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={editingMilestone.name}
                                onChange={(e) => setEditingMilestone(prev => prev ? { ...prev, name: e.target.value } : null)}
                                className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-gray-300"
                                placeholder={t('projects.milestoneName')}
                              />
                              <button
                                onClick={() => setEditingMilestone(null)}
                                className="p-2 text-gray-400 hover:text-gray-600"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                            <textarea
                              value={editingMilestone.description}
                              onChange={(e) => setEditingMilestone(prev => prev ? { ...prev, description: e.target.value } : null)}
                              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-gray-300 resize-none"
                              rows={2}
                              placeholder="Description..."
                            />
                            <div className="flex items-center gap-2">
                              <button
                                className="flex items-center gap-1 px-3 py-2 bg-gray-100 border border-gray-200 rounded-lg text-sm hover:bg-gray-200"
                                onClick={() => (document.getElementById(`edit-milestone-date-${milestone.id}`) as HTMLInputElement)?.showPicker()}
                              >
                                <Calendar className="w-4 h-4" />
                                {editingMilestone.dueDate || t('projects.selectDate')}
                              </button>
                              <input
                                id={`edit-milestone-date-${milestone.id}`}
                                type="date"
                                value={editingMilestone.dueDate || ''}
                                onChange={(e) => setEditingMilestone(prev => prev ? { ...prev, dueDate: e.target.value || null } : null)}
                                className="sr-only"
                              />
                              <button
                                onClick={handleUpdateMilestone}
                                className="ml-auto px-3 py-2 bg-gray-600 text-white text-sm rounded-lg hover:bg-gray-700"
                              >
                                {t('common.save')}
                              </button>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div key={milestone.id} className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors">
                          <button
                            onClick={() => handleToggleMilestoneComplete(milestone)}
                            className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${
                              milestone.completed 
                                ? 'bg-green-500 border-green-500' 
                                : 'border-gray-300 hover:border-gray-400'
                            }`}
                          >
                            {milestone.completed && <Check className="w-3 h-3 text-white" />}
                          </button>
                          <span className={`flex-1 text-sm ${milestone.completed ? 'line-through text-gray-400' : 'text-gray-800'}`}>
                            {milestone.name}
                          </span>
                          {milestone.dueDate ? (
                            <span className="text-xs text-gray-500">{milestone.dueDate}</span>
                          ) : (
                            <button
                              onClick={() => (document.getElementById(`milestone-date-${milestone.id}`) as HTMLInputElement)?.showPicker()}
                              className="p-1 text-gray-400 hover:text-gray-600"
                            >
                              <Calendar className="w-4 h-4" />
                            </button>
                          )}
                          <input
                            id={`milestone-date-${milestone.id}`}
                            type="date"
                            value={milestone.dueDate || ''}
                            onChange={(e) => {
                              const newDate = e.target.value || null;
                              setMilestones(prev => prev.map(m => m.id === milestone.id ? { ...m, dueDate: newDate } : m));
                            }}
                            className="sr-only"
                          />
                          <button
                            onClick={() => setEditingMilestone(milestone)}
                            className="p-1 text-gray-400 hover:text-gray-600"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDeleteMilestone(milestone.id)}
                            className="p-1 text-gray-400 hover:text-red-500"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Add Milestone Form */}
                {showMilestoneForm && (
                  <div className="bg-gray-50 rounded-lg p-4 space-y-3">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-gray-400" />
                      <input
                        type="text"
                        value={newMilestone.name}
                        onChange={(e) => setNewMilestone(prev => ({ ...prev, name: e.target.value }))}
                        className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-gray-300"
                        placeholder={t('projects.milestoneName')}
                        autoFocus
                      />
                      <button
                        onClick={() => (document.getElementById('new-milestone-due-date') as HTMLInputElement)?.showPicker()}
                        className="flex items-center justify-center w-10 h-10 bg-white border border-gray-200 rounded-lg hover:bg-gray-50"
                      >
                        <Calendar className="w-4 h-4 text-gray-500" />
                      </button>
                      <input
                        id="new-milestone-due-date"
                        type="date"
                        value={newMilestone.dueDate}
                        onChange={(e) => setNewMilestone(prev => ({ ...prev, dueDate: e.target.value }))}
                        className="sr-only"
                      />
                    </div>
                    <textarea
                      value={newMilestone.description}
                      onChange={(e) => setNewMilestone(prev => ({ ...prev, description: e.target.value }))}
                      className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-gray-300 resize-none"
                      rows={2}
                      placeholder="Description..."
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => setShowMilestoneForm(false)}
                        className="px-3 py-1.5 text-sm text-gray-600 hover:text-gray-800"
                      >
                        {t('common.cancel')}
                      </button>
                      <button
                        onClick={handleAddMilestone}
                        className="px-3 py-1.5 bg-gray-600 text-white text-sm rounded hover:bg-gray-700"
                      >
                        {t('projects.addMilestone')}
                      </button>
                    </div>
                  </div>
                )}

                {!showMilestoneForm && (
                  <button
                    onClick={() => {
                      setShowMilestoneForm(true);
                      setNewMilestone({ name: '', description: '', dueDate: '' });
                    }}
                    className="flex items-center gap-2 px-3 py-2 border border-dashed border-gray-300 rounded-lg text-sm text-gray-500 hover:border-gray-400 hover:text-gray-600 transition-colors w-full justify-center"
                  >
                    <Plus className="w-4 h-4" />
                    {t('projects.milestone')}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right Panel - 30% Width */}
          <div className={`${isRightPanelCollapsed ? 'w-0 overflow-hidden' : 'w-[30%]'} transition-all duration-300 border-l border-gray-200 flex flex-col`}>
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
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
                    {/* Leader */}
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-gray-500">{t('common.leaderLabel')}</span>
                      <div className="relative property-dropdown">
                        <button
                          onClick={() => { setEditingProperty('leaderId'); setPersonSearch(''); }}
                          className="text-xs text-gray-700 cursor-pointer hover:text-gray-900 px-2 py-0.5 rounded hover:bg-gray-100 flex items-center gap-1"
                        >
                          {project.leaderName || t('common.notSet')}
                          <ChevronDown className="w-3 h-3" />
                        </button>
                        {editingProperty === 'leaderId' && (
                          <div className="absolute right-0 top-full mt-1 w-44 bg-white border border-gray-150 rounded-lg shadow-sm z-50">
                            <div className="p-1.5 border-b border-gray-100">
                              <input
                                type="text"
                                placeholder={t('common.search')}
                                value={personSearch}
                                onChange={(e) => setPersonSearch(e.target.value)}
                                onClick={(e) => e.stopPropagation()}
                                className="w-full px-2 py-1 text-xs border border-gray-200 rounded focus:outline-none focus:border-blue-400"
                              />
                            </div>
                            <div className="max-h-40 overflow-y-auto">
                              <button
                                onClick={() => handleUpdateProperty('leaderId', 0)}
                                className="w-full text-left px-3 py-1.5 text-xs text-gray-700 hover:bg-gray-50"
                              >
                                {t('projects.selectLeader')}
                              </button>
                              {users
                                .filter((user) => user.name.toLowerCase().includes(personSearch.toLowerCase()))
                                .map((user) => (
                                  <button
                                    key={user.id}
                                    onClick={() => handleUpdateProperty('leaderId', user.id)}
                                    className={`w-full text-left px-3 py-1.5 text-xs ${
                                      project.leaderId === user.id ? 'bg-gray-50 text-gray-900' : 'text-gray-700 hover:bg-gray-50'
                                    }`}
                                  >
                                    {user.name}
                                  </button>
                                ))}
                              {users.filter((user) => user.name.toLowerCase().includes(personSearch.toLowerCase())).length === 0 && (
                                <div className="px-3 py-1.5 text-xs text-gray-400">{t('common.none')}</div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Status */}
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-gray-500">{t('common.status')}</span>
                      <div className="relative property-dropdown">
                        <button
                          onClick={() => setEditingProperty('status')}
                          className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-xs cursor-pointer hover:opacity-80 ${
                            project.status === 4 ? 'bg-green-100 text-green-700' :
                            project.status === 3 ? 'bg-blue-100 text-blue-700' :
                            project.status === 2 ? 'bg-yellow-100 text-yellow-700' :
                            project.status === 5 ? 'bg-gray-100 text-gray-700' :
                            'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {getStatusIcon(project.status)}
                          {getStatusLabel(project.status)}
                          <ChevronDown className="w-3 h-3" />
                        </button>
                        {editingProperty === 'status' && (
                          <div className="absolute right-0 top-full mt-1 w-36 bg-white border border-gray-150 rounded-lg shadow-sm z-50 overflow-y-auto max-h-48">
                            {projectStatusOptions.map((option) => (
                              <button
                                key={option.value}
                                onClick={() => handleUpdateProperty('status', option.value)}
                                className={`w-full text-left px-3 py-1.5 text-xs flex items-center gap-2 ${
                                  project.status === option.value ? 'bg-gray-50 text-gray-900' : 'text-gray-700 hover:bg-gray-50'
                                }`}
                              >
                                {getStatusIcon(option.value)}
                                {option.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Priority */}
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-gray-500">{t('common.priority')}</span>
                      <div className="relative property-dropdown">
                        <button
                          onClick={() => setEditingProperty('priority')}
                          className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-xs cursor-pointer hover:opacity-80 ${
                            project.priority === 1 ? 'bg-red-100 text-red-700' :
                            project.priority === 2 ? 'bg-orange-100 text-orange-700' :
                            project.priority === 3 ? 'bg-yellow-100 text-yellow-700' :
                            project.priority === 4 ? 'bg-blue-100 text-blue-700' :
                            'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {getPriorityIcon(project.priority)}
                          {getPriorityLabel(project.priority)}
                          <ChevronDown className="w-3 h-3" />
                        </button>
                        {editingProperty === 'priority' && (
                          <div className="absolute right-0 top-full mt-1 w-36 bg-white border border-gray-150 rounded-lg shadow-sm z-50 overflow-y-auto max-h-48">
                            {projectPriorityOptions.map((option) => (
                              <button
                                key={option.value}
                                onClick={() => handleUpdateProperty('priority', option.value)}
                                className={`w-full text-left px-3 py-1.5 text-xs flex items-center gap-2 ${
                                  project.priority === option.value ? 'bg-gray-50 text-gray-900' : 'text-gray-700 hover:bg-gray-50'
                                }`}
                              >
                                {getPriorityIcon(option.value)}
                                {option.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Labels */}
                    <div className="space-y-1">
                      <span className="text-xs text-gray-500">{t('common.labels')}</span>
                      <div className="flex flex-wrap gap-1">
                        {project.labels.length === 0 ? (
                          <button
                            onClick={handleOpenLabelMenu}
                            className="text-xs text-gray-400 hover:text-gray-600 flex items-center gap-1"
                          >
                            <Plus className="w-3 h-3" />
                            {t('common.addLabel')}
                          </button>
                        ) : (
                          <>
                            {project.labels.map((label) => (
                              <span
                                key={label.id}
                                className="px-2 py-0.5 rounded text-xs"
                                style={{ backgroundColor: label.color + '20', color: label.color }}
                              >
                                {label.name}
                              </span>
                            ))}
                            <button
                              onClick={handleOpenLabelMenu}
                              className="text-xs text-gray-400 hover:text-gray-600 flex items-center justify-center w-5 h-5 rounded-full hover:bg-gray-100"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Dates */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1 text-xs text-gray-500">
                          <Calendar className="w-3 h-3" />
                          {t('projects.startDate')}
                        </span>
                        <div className="relative property-dropdown">
                          {editingProperty === 'startDate' ? (
                            <input
                              type="date"
                              value={project.startDate || ''}
                              onChange={(e) => handleUpdateProperty('startDate', e.target.value || null)}
                              className="text-xs border border-gray-150 rounded px-2 py-1 focus:outline-none focus:border-gray-300 bg-white z-50 relative"
                              autoFocus
                            />
                          ) : (
                            <button
                              onClick={() => setEditingProperty('startDate')}
                              className="text-xs text-gray-700 cursor-pointer hover:text-gray-900 px-2 py-0.5 rounded hover:bg-gray-100 flex items-center gap-1"
                            >
                              {project.startDate || t('common.notSet')}
                              <Calendar className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1 text-xs text-gray-500">
                          <Calendar className="w-3 h-3" />
                          {t('projects.targetDate')}
                        </span>
                        <div className="relative property-dropdown">
                          {editingProperty === 'endDate' ? (
                            <input
                              type="date"
                              value={project.endDate || ''}
                              onChange={(e) => handleUpdateProperty('endDate', e.target.value || null)}
                              className="text-xs border border-gray-150 rounded px-2 py-1 focus:outline-none focus:border-gray-300 bg-white z-50 relative"
                              autoFocus
                            />
                          ) : (
                            <button
                              onClick={() => setEditingProperty('endDate')}
                              className="text-xs text-gray-700 cursor-pointer hover:text-gray-900 px-2 py-0.5 rounded hover:bg-gray-100 flex items-center gap-1"
                            >
                              {project.endDate || t('common.notSet')}
                              <Calendar className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Progress Card */}
              <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
                <button
                  onClick={() => toggleCard('progress')}
                  className="w-full flex items-center justify-between px-4 py-3 hover:bg-gray-50 transition-colors"
                >
                  <span className="text-sm font-medium text-gray-800">{t('projects.colProgress')}</span>
                  <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${cardExpandedStates.progress ? 'rotate-180' : ''}`} />
                </button>
                {cardExpandedStates.progress && (
                  <div className="px-4 pb-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-2xl font-bold text-gray-800">{progressPercent}%</span>
                      <span className="text-xs text-gray-500">{t('projects.milestonesProgress', { done: completedMilestones, total: milestones.length })}</span>
                    </div>
                    <div className="w-full bg-gray-200 rounded-full h-2">
                      <div
                        className="bg-gray-600 h-2 rounded-full transition-all duration-500"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Updates Card */}
              <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
                <button
                  onClick={() => toggleCard('updates')}
                  className="w-full flex items-center justify-between px-4 py-3 hover:bg-gray-50 transition-colors"
                >
                  <span className="text-sm font-medium text-gray-800">{t('common.updates')}</span>
                  <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${cardExpandedStates.updates ? 'rotate-180' : ''}`} />
                </button>
                {cardExpandedStates.updates && (
                  <div className="px-4 pb-4">
                    <div className="text-sm text-gray-500 py-4 text-center">
                      {t('common.noUpdates')}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Label Menu */}
      {showLabelMenu && (
        <div 
          className="label-menu fixed bg-white rounded-lg shadow-xl border border-gray-150 w-64 z-50"
          style={{ left: labelMenuPosition.x, top: labelMenuPosition.y }}
        >
          {isColorMode ? (
            <>
              <div className="px-3 py-2">
                <input
                  type="text"
                  value={labelSearchText}
                  onChange={(e) => setLabelSearchText(e.target.value)}
                  placeholder={t('projects.labelColorHint')}
                  className="w-full px-3 py-2 border border-gray-200 rounded text-sm focus:outline-none focus:border-gray-400"
                />
              </div>
              <div className="px-3 pb-3 max-h-48 overflow-y-auto">
                <div className="border-t border-gray-150 my-2"></div>
                <div className="space-y-1">
                  {labelColors.filter(color => 
                    colorNames[color].toLowerCase().includes(labelSearchText.toLowerCase())
                  ).map((color) => (
                    <button
                      key={color}
                      onClick={() => handleSelectColorAndCreate(color)}
                      className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-gray-50 transition-colors"
                    >
                      <div
                        className="w-3 h-3 rounded-full"
                        style={{ backgroundColor: color }}
                      />
                      <span className="text-sm text-gray-700">{colorNames[color]}</span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="px-3 py-2">
                <input
                  type="text"
                  value={labelSearchText}
                  onChange={(e) => setLabelSearchText(e.target.value)}
                  placeholder={t('projects.labelSearch')}
                  className="w-full px-3 py-2 border border-gray-200 rounded text-sm focus:outline-none focus:border-gray-400"
                  autoFocus
                />
              </div>
              <div className="px-3 pb-3 max-h-48 overflow-y-auto">
                {filteredLabels.length > 0 ? (
                  <div className="space-y-1">
                    {filteredLabels.map((label) => (
                      <button
                        key={label.id}
                        onClick={() => handleSelectLabel(label)}
                        className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-gray-50 transition-colors"
                      >
                        <div
                          className="w-3 h-3 rounded-full"
                          style={{ backgroundColor: label.color }}
                        />
                        <span className="text-sm text-gray-700">{label.name}</span>
                      </button>
                    ))}
                  </div>
                ) : labelSearchText.trim() !== '' ? (
                  <button
                    onClick={handleCreateNewLabel}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded hover:bg-gray-50 transition-colors"
                  >
                    <Plus className="w-4 h-4 text-gray-500" />
                    <span className="text-sm text-gray-500">{t('projects.labelCreate', { text: labelSearchText })}</span>
                  </button>
                ) : (
                  <div className="text-sm text-gray-400 py-2 text-center">
                    {t('projects.labelsEmpty')}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </Layout>
  );
}