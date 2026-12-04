import { useEffect, useState, useRef } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import Layout from '@/components/Layout/Layout';
import RichTextEditor from '@/components/RichTextEditor';
import { mockUsers } from '@/data/mockData';
import { projectApi, milestoneApi, userApi, teamApi, type ProjectResponse, type UserResponse, type TeamResponse } from '@/services/api';
import { Plus, Filter, ChevronDown, ChevronRight, Settings, Check, X, Calendar, User, Users, Tag, Inbox, Clock, Play, AlertCircle, Minus, ArrowUp, ArrowDown, AlertTriangle, Star } from 'lucide-react';

/** Strip HTML tags and collapse whitespace for list-view previews. */
function stripHtml(html?: string | null): string {
  if (!html) return '';
  const plain = html.replace(/<[^>]+>/g, '');
  return plain.replace(/\s+/g, ' ').trim();
}
import type { GetServerSidePropsContext, GetServerSidePropsResult } from 'next';

export async function getServerSideProps(context: GetServerSidePropsContext): Promise<GetServerSidePropsResult<{}>> {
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
    props: {},
  };
}

export default function Projects() {
  const router = useRouter();
  const { t } = useTranslation();
  const { isAuthenticated, loading: authLoading, user } = useAuth();
  const { addToast } = useToast();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedChip, setSelectedChip] = useState('all');
  const [showFilterDropdown, setShowFilterDropdown] = useState(false);
  const [showColumnsDropdown, setShowColumnsDropdown] = useState(false);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [selectedStatus, setSelectedStatus] = useState<string | null>(null);
  const [selectedCreator, setSelectedCreator] = useState<string | null>(null);
  const [showMilestoneForm, setShowMilestoneForm] = useState(false);
  const [newMilestone, setNewMilestone] = useState({
    name: '',
    description: '',
    dueDate: '',
  });
  const [milestones, setMilestones] = useState<Array<{ id: string; name: string; dueDate: string; description: string }>>([]);
  const [projectDescriptionRows, setProjectDescriptionRows] = useState(3);
  const [projects, setProjects] = useState<ProjectResponse[]>([]);
  const [users, setUsers] = useState<UserResponse[]>([]);
  const [teams, setTeams] = useState<TeamResponse[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const milestoneRef = useRef<HTMLDivElement>(null);

  const teamIdParam = router.isReady && typeof router.query.teamId === 'string'
    ? Number(router.query.teamId)
    : null;

  const [enabledColumns, setEnabledColumns] = useState({
    name: true,
    description: true,
    progress: true,
    issues: true,
    leader: true,
  });

  const [newProject, setNewProject] = useState({
    name: '',
    summary: '',
    description: '',
    status: 'backlog',
    priority: 'no_priority',
    leaderId: '1',
    teamIds: [] as string[],
    primaryTeamId: '',
    memberIds: [] as string[],
    startDate: '',
    endDate: '',
    labels: [] as string[],
  });

  const [showStatusDropdown, setShowStatusDropdown] = useState(false);
  const [showPriorityDropdown, setShowPriorityDropdown] = useState(false);
  const [showTeamDropdown, setShowTeamDropdown] = useState(false);
  const [showLeaderDropdown, setShowLeaderDropdown] = useState(false);
  const [showMembersDropdown, setShowMembersDropdown] = useState(false);
  const [leaderSearch, setLeaderSearch] = useState('');
  const [memberSearch, setMemberSearch] = useState('');

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.push('/login');
    }
  }, [isAuthenticated, authLoading, router]);

  useEffect(() => {
    if (!authLoading && isAuthenticated) {
      fetchUsers();
      fetchTeams();
    }
  }, [authLoading, isAuthenticated]);

  useEffect(() => {
    if (!authLoading && isAuthenticated && router.isReady) {
      fetchProjects();
    }
  }, [authLoading, isAuthenticated, router.isReady, teamIdParam]);

  useEffect(() => {
    if (showCreateDialog && teams.length > 0 && newProject.teamIds.length === 0) {
      const defaultTeam = teamIdParam ? teams.find(team => team.id === teamIdParam) : undefined;
      const teamId = (defaultTeam ?? teams[0]).id.toString();
      setNewProject(prev => ({ ...prev, teamIds: [teamId], primaryTeamId: teamId }));
    }
  }, [showCreateDialog, teams, newProject.teamIds, teamIdParam]);

  useEffect(() => {
    const closeDropdowns = () => {
      setShowStatusDropdown(false);
      setShowPriorityDropdown(false);
      setShowTeamDropdown(false);
      setShowLeaderDropdown(false);
      setShowMembersDropdown(false);
    };

    document.addEventListener('click', closeDropdowns);
    return () => document.removeEventListener('click', closeDropdowns);
  }, []);

  useEffect(() => {
    if (showMilestoneForm && milestoneRef.current) {
      setTimeout(() => {
        milestoneRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 100);
    }
  }, [showMilestoneForm]);

  const fetchProjects = async () => {
    if (!user?.id) return;
    
    try {
      const data = teamIdParam
        ? await projectApi.getProjectsByTeam(teamIdParam)
        : await projectApi.getMyProjects();
      setProjects(data);
    } catch (error) {
      console.error('Failed to fetch projects:', error);
      if (error instanceof Error) {
        addToast('error', error.message);
      }
    }
  };

  const fetchUsers = async () => {
    try {
      const data = await userApi.getAllUsers();
      setUsers(data);
    } catch (error) {
      console.error('Failed to fetch users:', error);
      if (error instanceof Error) {
        addToast('error', error.message);
      }
    }
  };

  const fetchTeams = async () => {
    if (!user?.id) return;
    
    try {
      const data = await teamApi.getTeamsForUser(Number(user.id));
      setTeams(data);
    } catch (error) {
      console.error('Failed to fetch teams:', error);
      if (error instanceof Error) {
        addToast('error', error.message);
      }
    }
  };

  const chipOptions = [
    { id: 'all', label: t('projects.allProjects') },
    { id: 'milestone', label: t('projects.hasMilestone') },
    { id: 'no-milestone', label: t('projects.noMilestone') },
    { id: 'archived', label: t('projects.archived') },
  ];

  const statusOptions = [
    { id: 'active', label: t('projects.filterActive') },
    { id: 'completed', label: t('projects.filterCompleted') },
    { id: 'paused', label: t('projects.filterPaused') },
  ];

  const creatorOptions = users.map(user => ({ id: user.id.toString(), label: user.name }));

  const columnOptions = [
    { id: 'name', label: t('projects.colName') },
    { id: 'description', label: t('projects.colDescription') },
    { id: 'progress', label: t('projects.colProgress') },
    { id: 'issues', label: t('projects.colIssues') },
    { id: 'leader', label: t('projects.colLeader') },
  ];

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

  const filteredProjects = projects.filter(project => {
    const matchesSearch = project.name.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesChip = selectedChip === 'all' || 
      (selectedChip === 'milestone' && project.milestones.length > 0) ||
      (selectedChip === 'no-milestone' && project.milestones.length === 0) ||
      (selectedChip === 'archived' && project.status === 4);
    const matchesStatus = !selectedStatus || (selectedStatus === 'completed' ? project.status === 4 : project.status !== 4);
    const matchesCreator = !selectedCreator || project.leaderId.toString() === selectedCreator;
    return matchesSearch && matchesChip && matchesStatus && matchesCreator;
  });

  const scopedTeam = teamIdParam ? teams.find(team => team.id === teamIdParam) : undefined;

  const toggleColumn = (columnId: string) => {
    setEnabledColumns(prev => ({
      ...prev,
      [columnId]: !prev[columnId as keyof typeof prev],
    }));
  };

  const toggleMember = (userId: string) => {
    setNewProject(prev => ({
      ...prev,
      memberIds: prev.memberIds.includes(userId)
        ? prev.memberIds.filter(id => id !== userId)
        : [...prev.memberIds, userId],
    }));
  };

  const toggleProjectTeam = (teamId: string) => {
    setNewProject(prev => {
      const selected = prev.teamIds.includes(teamId);
      const teamIds = selected
        ? prev.teamIds.filter(id => id !== teamId)
        : [...prev.teamIds, teamId];
      let primaryTeamId = prev.primaryTeamId;
      if (!selected && !primaryTeamId) {
        primaryTeamId = teamId;
      }
      if (selected && primaryTeamId === teamId) {
        primaryTeamId = teamIds[0] ?? '';
      }
      return { ...prev, teamIds, primaryTeamId };
    });
  };

  const setProjectPrimaryTeam = (teamId: string) => {
    setNewProject(prev => prev.teamIds.includes(teamId)
      ? { ...prev, primaryTeamId: teamId }
      : prev);
  };

  const handleCreateProject = async () => {
    if (!newProject.name.trim()) {
      addToast('error', t('projects.nameRequired'));
      return;
    }

    const teamIds = newProject.teamIds.map(id => parseInt(id));
    if (teamIds.length === 0) {
      addToast('error', t('projects.teamRequired'));
      return;
    }
    const primaryTeamId = newProject.primaryTeamId
      ? parseInt(newProject.primaryTeamId)
      : teamIds[0];

    setIsLoading(true);
    try {
      const statusOption = projectStatusOptions.find(s => s.id === newProject.status);
      const priorityOption = projectPriorityOptions.find(p => p.id === newProject.priority);

      const milestoneData = milestones.map(m => ({
        name: m.name,
        description: m.description,
        dueDate: m.dueDate || undefined,
      }));

      const projectData = {
        name: newProject.name,
        summary: newProject.summary,
        description: newProject.description,
        status: statusOption?.value || 1,
        priority: priorityOption?.value || 0,
        leaderId: parseInt(newProject.leaderId),
        teamIds,
        primaryTeamId,
        memberIds: newProject.memberIds.map(id => parseInt(id)),
        startDate: newProject.startDate || undefined,
        endDate: newProject.endDate || undefined,
        milestones: milestoneData.length > 0 ? milestoneData : undefined,
      };

      await projectApi.createProject(projectData);
      addToast('success', t('projects.created'));
      
      setShowCreateDialog(false);
      setNewProject({
        name: '',
        summary: '',
        description: '',
        status: 'backlog',
        priority: 'no_priority',
        leaderId: '1',
        teamIds: [],
        primaryTeamId: '',
        memberIds: [],
        startDate: '',
        endDate: '',
        labels: [],
      });
      setMilestones([]);
      fetchProjects();
    } catch (error) {
      console.error('Failed to create project:', error);
      if (error instanceof Error) {
        addToast('error', error.message);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteMilestone = (milestoneId: string) => {
    setMilestones(prev => prev.filter(m => m.id !== milestoneId));
  };

  const handleAddMilestone = () => {
    if (!newMilestone.name.trim()) {
      addToast('error', t('projects.milestoneNameRequired'));
      return;
    }
    const newMilestoneItem = {
      id: Date.now().toString(),
      name: newMilestone.name,
      dueDate: newMilestone.dueDate,
      description: newMilestone.description,
    };
    setMilestones(prev => [...prev, newMilestoneItem]);
    setShowMilestoneForm(false);
    setNewMilestone({ name: '', description: '', dueDate: '' });
  };

  const getStatusIcon = (status: number) => {
    const option = projectStatusOptions.find(s => s.value === status);
    if (option) {
      const Icon = option.icon;
      return <Icon className="w-3 h-3" />;
    }
    return null;
  };

  return (
    <Layout>
      <div className="h-full flex flex-col">
        {/* Header */}
        <div className="mb-2 pb-2 border-b border-gray-200 flex items-center justify-between">
          <div>
            <h1 className="text-base font-semibold text-gray-800">
              {scopedTeam ? `${t('projects.title')} · ${scopedTeam.name}` : t('projects.myTitle')}
            </h1>
            {!scopedTeam && (
              <p className="mt-0.5 text-xs text-gray-500">{t('projects.myScopeHint')}</p>
            )}
          </div>
          <div className="relative group">
            <button
              onClick={() => {
                if (teams.length > 0) {
                  const defaultTeam = teamIdParam ? teams.find(team => team.id === teamIdParam) : undefined;
                  const teamId = (defaultTeam ?? teams[0]).id.toString();
                  setNewProject(prev => ({ ...prev, teamIds: [teamId], primaryTeamId: teamId }));
                }
                setShowCreateDialog(true);
              }}
              className="flex items-center justify-center w-6 h-6 bg-gray-600 text-white rounded hover:bg-gray-700 transition-colors"
            >
              <Plus className="w-4 h-4" />
            </button>
            <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity">
              <div className="bg-gray-800 text-white text-xs px-2 py-1 rounded whitespace-nowrap">
                {t('projects.create')}
              </div>
            </div>
          </div>
        </div>

        {/* Filter Area */}
        <div className="mb-2 pb-2 border-b border-gray-200 flex items-center justify-between">
          {/* Chips Filters */}
          <div className="flex items-center gap-1">
            {chipOptions.map((chip) => (
              <button
                key={chip.id}
                onClick={() => setSelectedChip(chip.id)}
                className={`px-2 py-0.5 rounded-full text-xs font-medium transition-colors ${
                  selectedChip === chip.id
                    ? 'bg-gray-600 text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-1">
            {/* Filter Button with Dropdown */}
            <div className="relative">
              <button
                onClick={() => {
                  setShowFilterDropdown(!showFilterDropdown);
                  setShowColumnsDropdown(false);
                }}
                className="flex items-center gap-1 px-2 py-1 bg-gray-100 border border-gray-200 rounded hover:bg-gray-200 transition-colors"
              >
                <Filter className="w-3 h-3 text-gray-500" />
                <span className="text-xs text-gray-600">{t('common.filter')}</span>
                <ChevronDown className={`w-3 h-3 text-gray-400 transition-transform ${showFilterDropdown ? 'rotate-180' : ''}`} />
              </button>

              {/* Filter Dropdown */}
              {showFilterDropdown && (
                <div className="absolute right-0 top-full mt-2 w-64 bg-white rounded-lg shadow-lg border border-gray-200 py-2 z-20">
                  {/* Status Filter */}
                  <div className="px-4 py-2 border-b border-gray-100">
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">{t('common.status')}</p>
                    <div className="space-y-1">
                      {statusOptions.map((status) => (
                        <label
                          key={status.id}
                          className="flex items-center gap-2 cursor-pointer hover:bg-gray-50 px-2 py-1 rounded"
                        >
                          <input
                            type="radio"
                            name="status"
                            value={status.id}
                            checked={selectedStatus === status.id}
                            onChange={(e) => setSelectedStatus(e.target.value)}
                            className="w-4 h-4 text-blue-600"
                          />
                          <span className="text-sm text-gray-700">{status.label}</span>
                        </label>
                      ))}
                      <label
                        className="flex items-center gap-2 cursor-pointer hover:bg-gray-50 px-2 py-1 rounded"
                      >
                        <input
                          type="radio"
                          name="status"
                          value=""
                          checked={selectedStatus === null}
                          onChange={() => setSelectedStatus(null)}
                          className="w-4 h-4 text-blue-600"
                        />
                        <span className="text-sm text-gray-700">{t('common.all')}</span>
                      </label>
                    </div>
                  </div>

                  {/* Creator Filter */}
                  <div className="px-4 py-2">
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">{t('projects.creator')}</p>
                    <div className="space-y-1">
                      {creatorOptions.map((creator) => (
                        <label
                          key={creator.id}
                          className="flex items-center gap-2 cursor-pointer hover:bg-gray-50 px-2 py-1 rounded"
                        >
                          <input
                            type="radio"
                            name="creator"
                            value={creator.id}
                            checked={selectedCreator === creator.id}
                            onChange={(e) => setSelectedCreator(e.target.value)}
                            className="w-4 h-4 text-blue-600"
                          />
                          <span className="text-sm text-gray-700">{creator.label}</span>
                        </label>
                      ))}
                      <label
                        className="flex items-center gap-2 cursor-pointer hover:bg-gray-50 px-2 py-1 rounded"
                      >
                        <input
                          type="radio"
                          name="creator"
                          value=""
                          checked={selectedCreator === null}
                          onChange={() => setSelectedCreator(null)}
                          className="w-4 h-4 text-blue-600"
                        />
                        <span className="text-sm text-gray-700">{t('common.all')}</span>
                      </label>
                    </div>
                  </div>

                  {/* Reset Button */}
                  <div className="px-4 pt-2">
                    <button
                      onClick={() => {
                        setSelectedStatus(null);
                        setSelectedCreator(null);
                      }}
                      className="w-full text-left px-2 py-1 text-sm text-red-600 hover:bg-gray-50 rounded"
                    >
                      {t('common.resetFilters')}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Columns Button with Dropdown */}
            <div className="relative">
              <button
                onClick={() => {
                  setShowColumnsDropdown(!showColumnsDropdown);
                  setShowFilterDropdown(false);
                }}
                className="flex items-center gap-1 px-2 py-1 bg-gray-100 border border-gray-200 rounded hover:bg-gray-200 transition-colors"
              >
                <Settings className="w-3 h-3 text-gray-500" />
                <span className="text-xs text-gray-600">{t('common.columns')}</span>
                <ChevronDown className={`w-3 h-3 text-gray-400 transition-transform ${showColumnsDropdown ? 'rotate-180' : ''}`} />
              </button>

              {/* Columns Dropdown */}
              {showColumnsDropdown && (
                <div className="absolute right-0 top-full mt-2 w-48 bg-white rounded-lg shadow-lg border border-gray-200 py-2 z-20">
                  <div className="px-4 py-2">
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">{t('common.columns')}</p>
                    <div className="space-y-1">
                      {columnOptions.map((column) => (
                        <label
                          key={column.id}
                          className="flex items-center justify-between cursor-pointer hover:bg-gray-50 px-2 py-1 rounded"
                        >
                          <span className="text-sm text-gray-700">{column.label}</span>
                          <button
                            type="button"
                            onClick={() => toggleColumn(column.id)}
                            className={`w-4 h-4 rounded flex items-center justify-center ${
                              enabledColumns[column.id as keyof typeof enabledColumns]
                                ? 'bg-gray-600 text-white'
                                : 'border border-gray-300'
                            }`}
                          >
                            {enabledColumns[column.id as keyof typeof enabledColumns] && (
                              <Check className="w-3 h-3" />
                            )}
                          </button>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Projects Table */}
        <div className="flex-1 overflow-y-auto">
          <div className="min-w-full">
            <table className="min-w-full">
              <thead>
                <tr className="bg-gray-50">
                  {enabledColumns.name && (
                    <th className="text-left px-3 py-2 text-xs font-semibold text-gray-600 uppercase tracking-wider">{t('projects.colName')}</th>
                  )}
                  {enabledColumns.description && (
                    <th className="text-left px-3 py-2 text-xs font-semibold text-gray-600 uppercase tracking-wider">{t('projects.colDescription')}</th>
                  )}
                  {enabledColumns.progress && (
                    <th className="text-left px-3 py-2 text-xs font-semibold text-gray-600 uppercase tracking-wider">{t('projects.colProgress')}</th>
                  )}
                  {enabledColumns.issues && (
                    <th className="text-left px-3 py-2 text-xs font-semibold text-gray-600 uppercase tracking-wider">{t('projects.colIssues')}</th>
                  )}
                  {enabledColumns.leader && (
                    <th className="text-left px-3 py-2 text-xs font-semibold text-gray-600 uppercase tracking-wider">{t('projects.colLeader')}</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filteredProjects.map((project) => (
                  <tr 
                    key={project.id} 
                    className="hover:bg-gray-50 transition-colors cursor-pointer"
                    onClick={() => router.push(`/projects/${project.id}`)}
                  >
                    {enabledColumns.name && (
                      <td className="px-3 py-2">
                        <span className="text-sm font-medium text-gray-800">{project.name}</span>
                      </td>
                    )}
                    {enabledColumns.description && (
                      <td className="px-3 py-2">
                        <span className="text-sm text-gray-500">{stripHtml(project.summary) || stripHtml(project.description) || t('common.noDescription')}</span>
                      </td>
                    )}
                    {enabledColumns.progress && (
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 max-w-32 bg-gray-200 rounded-full h-1.5">
                            <div
                              className="bg-gray-600 h-1.5 rounded-full transition-all"
                              style={{ width: `${project.progress}%` }}
                            />
                          </div>
                          <span className="text-xs text-gray-600 w-10 text-right">{project.progress}%</span>
                        </div>
                      </td>
                    )}
                    {enabledColumns.issues && (
                      <td className="px-3 py-2">
                        <span className="text-sm text-gray-500">{project.openIssues}/{project.issueCount}</span>
                      </td>
                    )}
                    {enabledColumns.leader && (
                      <td className="px-3 py-2">
                        <span className="text-sm text-gray-600">{project.leaderName}</span>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {filteredProjects.length === 0 && (
              <div className="text-center py-8 text-gray-500">
                {scopedTeam ? t('projects.empty') : t('projects.myEmpty')}
              </div>
            )}
          </div>
        </div>

        {/* Create Project Dialog */}
        {showCreateDialog && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white rounded-lg shadow-xl w-full max-w-5xl h-[80vh] flex flex-col">
              {/* Dialog Header - Fixed */}
              <div className="flex items-center justify-between px-6 py-3">
                <div className="flex items-center gap-1">
                  <div className="relative">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowTeamDropdown(!showTeamDropdown);
                      }}
                      className="bg-gray-100 text-gray-700 px-2 py-1 rounded-full text-sm font-medium hover:bg-gray-200 transition-colors"
                    >
                      {teams.find(team => team.id.toString() === newProject.primaryTeamId)?.identifier
                        || teams[0]?.identifier
                        || t('common.selectTeam')}
                      {newProject.teamIds.length > 1 ? ` +${newProject.teamIds.length - 1}` : ''}
                    </button>
                    {showTeamDropdown && (
                      <div className="absolute left-0 top-full mt-1 w-64 bg-white rounded-lg shadow-lg border border-gray-200 py-1 z-30">
                        {teams.map((team) => {
                          const teamIdValue = team.id.toString();
                          const selected = newProject.teamIds.includes(teamIdValue);
                          const isPrimary = newProject.primaryTeamId === teamIdValue;
                          return (
                            <div
                              key={team.id}
                              className="flex items-center gap-1 px-2 py-1 hover:bg-gray-100"
                            >
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleProjectTeam(teamIdValue);
                                }}
                                className="flex flex-1 items-center gap-2 text-left text-sm"
                              >
                                <span className={`flex h-4 w-4 items-center justify-center rounded border ${
                                  selected ? 'bg-gray-600 border-gray-600 text-white' : 'border-gray-300'
                                }`}>
                                  {selected && <Check className="w-3 h-3" />}
                                </span>
                                <span>{team.identifier} - {team.name}</span>
                              </button>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setProjectPrimaryTeam(teamIdValue);
                                }}
                                disabled={!selected}
                                title={t('projects.setPrimaryTeam')}
                                className={`p-1 rounded ${
                                  !selected
                                    ? 'text-gray-200 cursor-not-allowed'
                                    : isPrimary
                                      ? 'text-yellow-500'
                                      : 'text-gray-300 hover:text-yellow-500'
                                }`}
                              >
                                <Star className="w-4 h-4" fill={isPrimary ? 'currentColor' : 'none'} />
                              </button>
                            </div>
                          );
                        })}
                        <div className="mt-1 border-t border-gray-100 px-3 py-1 text-xs text-gray-400">
                          {t('projects.primaryTeamHint')}
                        </div>
                      </div>
                    )}
                  </div>
                  <ChevronRight className="w-3 h-3 text-gray-400" />
                  <span className="text-sm font-semibold text-gray-800">{t('projects.createTitle')}</span>
                </div>
                <button
                  onClick={() => setShowCreateDialog(false)}
                  className="text-gray-400 hover:text-gray-600"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Dialog Content - Scrollable */}
              <div ref={scrollContainerRef} className="flex-1 overflow-y-auto flex flex-col">
                <div className="flex-1 px-6 py-4 space-y-4">
                  <div className="space-y-2">
                    {/* Project Name */}
                    <div>
                      <input
                        type="text"
                        placeholder={t('projects.namePlaceholder')}
                        value={newProject.name}
                        onChange={(e) => setNewProject({ ...newProject, name: e.target.value })}
                        className="w-full text-base font-semibold border-0 px-0 py-0 focus:ring-0 focus:outline-none"
                      />
                    </div>

                    {/* Summary */}
                    <div>
                      <input
                        type="text"
                        placeholder={t('projects.summaryPlaceholder')}
                        value={newProject.summary}
                        onChange={(e) => setNewProject({ ...newProject, summary: e.target.value })}
                        className="w-full border-0 px-0 py-0 text-sm focus:ring-0 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Chips Row */}
                  <div className="flex flex-wrap gap-2 relative z-10">
                  {/* Status */}
                  <div className="relative">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowStatusDropdown(!showStatusDropdown);
                        setShowPriorityDropdown(false);
                        setShowLeaderDropdown(false);
                        setShowMembersDropdown(false);
                      }}
                      className="flex items-center gap-1 px-2 py-1 bg-gray-100 border border-gray-200 rounded-full text-xs hover:bg-gray-200"
                    >
                      {(() => {
                        const status = projectStatusOptions.find(s => s.id === newProject.status);
                        if (status) {
                          const Icon = status.icon;
                          return (
                            <>
                              <Icon className="w-3 h-3" />
                              {status.label}
                            </>
                          );
                        }
                        return t('common.status');
                      })()}
                      <ChevronDown className="w-3 h-3" />
                    </button>
                    {showStatusDropdown && (
                      <div className="absolute left-0 top-full mt-1 w-44 bg-white rounded-lg shadow-lg border border-gray-200 py-1 z-30">
                        {projectStatusOptions.map((status) => {
                          const Icon = status.icon;
                          return (
                            <button
                              key={status.id}
                              onClick={() => {
                                setNewProject({ ...newProject, status: status.id });
                                setShowStatusDropdown(false);
                              }}
                              className={`w-full text-left px-3 py-1.5 text-xs hover:bg-gray-100 flex items-center gap-2 ${
                                newProject.status === status.id ? 'bg-gray-100' : ''
                              }`}
                            >
                              <Icon className="w-3 h-3 text-gray-400" />
                              {status.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Priority */}
                  <div className="relative">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setShowPriorityDropdown(!showPriorityDropdown);
                        setShowStatusDropdown(false);
                        setShowLeaderDropdown(false);
                        setShowMembersDropdown(false);
                      }}
                      className="flex items-center gap-1 px-2 py-1 bg-gray-100 border border-gray-200 rounded-full text-xs hover:bg-gray-200"
                    >
                      {(() => {
                        const priority = projectPriorityOptions.find(p => p.id === newProject.priority);
                        if (priority) {
                          const Icon = priority.icon;
                          return (
                            <>
                              <Icon className="w-3 h-3" />
                              {priority.label}
                            </>
                          );
                        }
                        return t('common.priority');
                      })()}
                      <ChevronDown className="w-3 h-3" />
                    </button>
                    {showPriorityDropdown && (
                      <div className="absolute left-0 top-full mt-1 w-44 bg-white rounded-lg shadow-lg border border-gray-200 py-1 z-30">
                        {projectPriorityOptions.map((priority) => {
                          const Icon = priority.icon;
                          return (
                            <button
                              key={priority.id}
                              onClick={() => {
                                setNewProject({ ...newProject, priority: priority.id });
                                setShowPriorityDropdown(false);
                              }}
                              className={`w-full text-left px-3 py-1.5 text-xs hover:bg-gray-100 flex items-center gap-2 ${
                              newProject.priority === priority.id ? 'bg-gray-100' : ''
                            }`}
                            >
                              <Icon className="w-3 h-3 text-gray-400" />
                              {priority.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Leader */}
                  <div className="relative">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setLeaderSearch('');
                        setShowLeaderDropdown(!showLeaderDropdown);
                        setShowStatusDropdown(false);
                        setShowPriorityDropdown(false);
                        setShowMembersDropdown(false);
                      }}
                      className="flex items-center gap-1 px-2 py-1 bg-gray-100 border border-gray-200 rounded-full text-xs hover:bg-gray-200"
                    >
                      <User className="w-3 h-3" />
                      {users.find(u => u.id.toString() === newProject.leaderId)?.name || t('common.leader')}
                      <ChevronDown className="w-3 h-3" />
                    </button>
                    {showLeaderDropdown && (
                      <div className="absolute left-0 top-full mt-1 w-48 bg-white rounded-lg shadow-lg border border-gray-200 py-1 z-30">
                        <div className="px-2 py-1.5 border-b border-gray-100">
                          <input
                            type="text"
                            placeholder={t('common.search')}
                            value={leaderSearch}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => setLeaderSearch(e.target.value)}
                            className="w-full px-2 py-1 text-xs border border-gray-200 rounded focus:outline-none focus:border-blue-400"
                            autoFocus
                          />
                        </div>
                        <div className="max-h-40 overflow-y-auto">
                          {users
                            .filter((user) => user.name.toLowerCase().includes(leaderSearch.toLowerCase()))
                            .map((user) => (
                              <button
                                key={user.id}
                                onClick={() => {
                                  setNewProject({ ...newProject, leaderId: user.id.toString() });
                                  setShowLeaderDropdown(false);
                                  setLeaderSearch('');
                                }}
                                className={`w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100 ${
                                  newProject.leaderId === user.id.toString() ? 'bg-gray-100' : ''
                                }`}
                              >
                                {user.name}
                              </button>
                            ))}
                          {users.filter((user) => user.name.toLowerCase().includes(leaderSearch.toLowerCase())).length === 0 && (
                            <div className="px-3 py-1.5 text-xs text-gray-400">{t('common.none')}</div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Members */}
                  <div className="relative">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setMemberSearch('');
                        setShowMembersDropdown(!showMembersDropdown);
                        setShowStatusDropdown(false);
                        setShowPriorityDropdown(false);
                        setShowLeaderDropdown(false);
                      }}
                      className="flex items-center gap-1 px-2 py-1 bg-gray-100 border border-gray-200 rounded-full text-xs hover:bg-gray-200"
                    >
                      <Users className="w-3 h-3" />
                      {t('projects.members', { count: newProject.memberIds.length })}
                      <ChevronDown className="w-3 h-3" />
                    </button>
                    {showMembersDropdown && (
                      <div className="absolute left-0 top-full mt-1 w-48 bg-white rounded-lg shadow-lg border border-gray-200 py-1 z-30">
                        <div className="px-2 py-1.5 border-b border-gray-100">
                          <input
                            type="text"
                            placeholder={t('common.search')}
                            value={memberSearch}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => setMemberSearch(e.target.value)}
                            className="w-full px-2 py-1 text-xs border border-gray-200 rounded focus:outline-none focus:border-blue-400"
                            autoFocus
                          />
                        </div>
                        <div className="max-h-40 overflow-y-auto">
                          {users
                            .filter((user) => user.name.toLowerCase().includes(memberSearch.toLowerCase()))
                            .map((user) => (
                              <label key={user.id} className="flex items-center gap-2 px-3 py-1 cursor-pointer hover:bg-gray-100">
                                <input
                                  type="checkbox"
                                  checked={newProject.memberIds.includes(user.id.toString())}
                                  onChange={() => toggleMember(user.id.toString())}
                                  className="w-4 h-4"
                                />
                                <span className="text-xs">{user.name}</span>
                              </label>
                            ))}
                          {users.filter((user) => user.name.toLowerCase().includes(memberSearch.toLowerCase())).length === 0 && (
                            <div className="px-3 py-1.5 text-xs text-gray-400">{t('common.none')}</div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Start */}
                  <button
                    type="button"
                    className="flex items-center gap-1 px-2 py-1 bg-gray-100 border border-gray-200 rounded-full text-xs hover:bg-gray-200"
                    onClick={() => (document.getElementById('start-date-input') as HTMLInputElement)?.showPicker()}
                  >
                    <Calendar className="w-3 h-3" />
                    <span>{newProject.startDate || t('projects.start')}</span>
                    <input
                      id="start-date-input"
                      type="date"
                      value={newProject.startDate}
                      onChange={(e) => setNewProject({ ...newProject, startDate: e.target.value })}
                      className="sr-only"
                    />
                  </button>

                  {/* Target */}
                  <button
                    type="button"
                    className="flex items-center gap-1 px-2 py-1 bg-gray-100 border border-gray-200 rounded-full text-xs hover:bg-gray-200"
                    onClick={() => (document.getElementById('target-date-input') as HTMLInputElement)?.showPicker()}
                  >
                    <Calendar className="w-3 h-3" />
                    <span>{newProject.endDate || t('projects.target')}</span>
                    <input
                      id="target-date-input"
                      type="date"
                      value={newProject.endDate}
                      onChange={(e) => setNewProject({ ...newProject, endDate: e.target.value })}
                      className="sr-only"
                    />
                  </button>

                  {/* Labels */}
                  <div className="flex items-center gap-1 px-2 py-1 bg-gray-100 border border-gray-200 rounded-full text-xs">
                    <Tag className="w-3 h-3" />
                    <span>{t('common.labels')}</span>
                  </div>
                </div>

                {/* Description */}
                <div>
                  <RichTextEditor
                    value={newProject.description}
                    onChange={(content) => setNewProject({ ...newProject, description: content })}
                    placeholder={t('projects.introPlaceholder')}
                    className="border-0"
                    showToolbar={false}
                  />
                </div>
              </div>
              
            {/* Milestone Area - At the bottom */}
            <div ref={milestoneRef} className="px-6 pb-4">
              <div className="bg-gray-100 rounded-lg overflow-hidden">
                {/* Milestone Title */}
                <div className="flex items-center justify-between px-4 py-2">
                  <span className="text-sm font-medium text-gray-700">{t('projects.milestone')}</span>
                  {!showMilestoneForm && (
                    <button
                      onClick={() => {
                        setShowMilestoneForm(true);
                        setNewMilestone({ name: '', description: '', dueDate: '' });
                      }}
                      className="flex items-center justify-center w-6 h-6 bg-white border border-gray-200 rounded hover:bg-gray-50"
                    >
                      <Plus className="w-4 h-4 text-gray-600" />
                    </button>
                  )}
                </div>

                {/* Milestone List */}
                <div className="px-4">
                  {milestones.length > 0 && (
                    <div className="space-y-0.5">
                      {milestones.map((milestone) => (
                        <div key={milestone.id} className="flex items-center justify-between py-1.5">
                          <span className="text-sm text-gray-800">{milestone.name}</span>
                          <div className="flex items-center gap-2">
                            {milestone.dueDate ? (
                              <span className="text-xs text-gray-500">{milestone.dueDate}</span>
                            ) : (
                              <button
                                onClick={() => (document.getElementById(`milestone-date-${milestone.id}`) as HTMLInputElement)?.showPicker()}
                                className="p-1 hover:bg-white rounded"
                              >
                                <Calendar className="w-3.5 h-3.5 text-gray-400" />
                              </button>
                            )}
                            <input
                              id={`milestone-date-${milestone.id}`}
                              type="date"
                              value={milestone.dueDate}
                              onChange={(e) => {
                                setMilestones(prev => prev.map(m => 
                                  m.id === milestone.id ? { ...m, dueDate: e.target.value } : m
                                ));
                              }}
                              className="sr-only"
                            />
                            <button
                              onClick={() => handleDeleteMilestone(milestone.id)}
                              className="p-1 hover:bg-white rounded"
                            >
                              <X className="w-3.5 h-3.5 text-gray-400" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Milestone Form */}
                {showMilestoneForm && (
                  <div className="px-4 py-3 space-y-3 border-t border-gray-200">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-gray-400" />
                      <input
                        type="text"
                        placeholder={t('projects.milestoneName')}
                        value={newMilestone.name}
                        onChange={(e) => setNewMilestone({ ...newMilestone, name: e.target.value })}
                        className="flex-1 px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm focus:ring-0 focus:outline-none focus:border-gray-300"
                      />
                      <button
                        className="flex items-center justify-center w-8 h-8 bg-white border border-gray-200 rounded-lg hover:bg-gray-50"
                        onClick={() => (document.getElementById('new-milestone-due-date') as HTMLInputElement)?.showPicker()}
                      >
                        <Calendar className="w-4 h-4 text-gray-500" />
                      </button>
                      <input
                        id="new-milestone-due-date"
                        type="date"
                        value={newMilestone.dueDate}
                        onChange={(e) => setNewMilestone({ ...newMilestone, dueDate: e.target.value })}
                        className="sr-only"
                      />
                    </div>

                    <textarea
                      placeholder="Description..."
                      value={newMilestone.description}
                      onChange={(e) => setNewMilestone({ ...newMilestone, description: e.target.value })}
                      className="w-full px-3 py-2 bg-white border border-gray-200 rounded-lg text-sm focus:ring-0 focus:outline-none focus:border-gray-300 resize-none"
                      rows={2}
                    />

                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => {
                          setShowMilestoneForm(false);
                          setNewMilestone({ name: '', description: '', dueDate: '' });
                        }}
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
              </div>
            </div>
          </div>

          {/* Dialog Footer */}
          <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-gray-200">
            <button
              onClick={() => setShowCreateDialog(false)}
              className="px-4 py-2 text-sm text-gray-600 hover:text-gray-800"
            >
              {t('common.cancel')}
            </button>
            <button
              onClick={handleCreateProject}
              disabled={isLoading}
              className="px-4 py-2 bg-gray-600 text-white text-sm rounded hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isLoading ? t('common.creating') : t('projects.create')}
            </button>
          </div>
        </div>
      </div>
    )}
      </div>
    </Layout>
  );
}