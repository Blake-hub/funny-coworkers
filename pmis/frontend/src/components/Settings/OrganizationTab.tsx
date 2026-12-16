import { useEffect, useState } from 'react';
import { organizationApi, userApi, type OrganizationResponse, type DepartmentResponse, type UserResponse } from '@/services/api';
import { Building2, Users, Network, Plus, Pencil, Trash2, ChevronRight, ChevronDown, X, Upload } from 'lucide-react';
import { useRouter } from 'next/router';

interface DepartmentTreeNode extends DepartmentResponse {
  children: DepartmentTreeNode[];
}

const MAX_CSV_FILE_SIZE = 1024 * 1024; // 1MB
const MAX_IMPORT_EMAILS = 500;

function getCookie(name: string): string | null {
  if (typeof window === 'undefined') return null;
  const value = `; ${document.cookie}`;
  const parts = value.split(`; ${name}=`);
  if (parts.length === 2) return parts.pop()?.split(';').shift() || null;
  return null;
}

export default function OrganizationTab() {
  const router = useRouter();
  const [organization, setOrganization] = useState<OrganizationResponse | null>(null);
  const [departments, setDepartments] = useState<DepartmentTreeNode[]>([]);
  const [employees, setEmployees] = useState<UserResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [editingOrg, setEditingOrg] = useState(false);
  const [orgForm, setOrgForm] = useState({ name: '', description: '', website: '' });
  const [expandedDepts, setExpandedDepts] = useState<Record<number, boolean>>({});
  const [showDeptModal, setShowDeptModal] = useState(false);
  const [editingDept, setEditingDept] = useState<DepartmentTreeNode | null>(null);
  const [deptForm, setDeptForm] = useState({ name: '', description: '', parentDepartmentId: undefined as number | undefined });
  const [showEmpModal, setShowEmpModal] = useState(false);
  const [editingEmp, setEditingEmp] = useState<UserResponse | null>(null);
  const [empForm, setEmpForm] = useState({ 
    name: '', email: '', password: '', departmentId: undefined as number | undefined });
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvEmails, setCsvEmails] = useState<string[]>([]);
  const [csvFileName, setCsvFileName] = useState('');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{ totalRequested: number; totalCreated: number; skipped: number } | null>(null);

  const ORG_ID = 1;

  useEffect(() => {
    const cookieToken = getCookie('pmis-token');
    const localStorageToken = localStorage.getItem('pmis-token');
    const token = cookieToken || localStorageToken;

    if (!token) {
      router.push('/login?reason=not-logged-in');
      return;
    }

    loadData();
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      setAuthError(null);
      const [orgData, deptsData, empsData] = await Promise.all([
        organizationApi.getOrganization(ORG_ID),
        organizationApi.getDepartments(ORG_ID),
        organizationApi.getEmployees(ORG_ID),
      ]);
      setOrganization(orgData);
      setOrgForm({
        name: orgData.name,
        description: orgData.description || '',
        website: orgData.website || '',
      });
      setDepartments(buildTree(deptsData));
      setEmployees(empsData);
    } catch (error: any) {
      console.error('Failed to load organization data:', error);
      if (error.message?.includes('401') || error.message?.includes('Unauthorized') || error.message?.includes('Invalid credentials')) {
        localStorage.removeItem('pmis-token');
        localStorage.removeItem('pmis-user');
        document.cookie = 'pmis-token=;expires=Thu, 01 Jan 1970 00:00:00 UTC;path=/;';
        router.push('/login?reason=auth-error');
        return;
      } else {
        setAuthError('Failed to load organization data. Please try again later.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSaveEmp = async () => {
    try {
      if (editingEmp) {
        // Fix: keep original role on update (backend @NotNull); only send password when non-empty (backend @Size min=6)
        const updateData: Parameters<typeof userApi.updateUser>[1] = {
          name: empForm.name,
          email: empForm.email,
          role: editingEmp.role,
          organizationId: ORG_ID,
          departmentId: empForm.departmentId,
        };
        if (empForm.password) {
          updateData.password = empForm.password;
        }
        await userApi.updateUser(editingEmp.id, updateData);
      } else {
        await userApi.createUser({ ...empForm, organizationId: ORG_ID, role: 'TEAM_MEMBER' });
      }
      setShowEmpModal(false);
      setEditingEmp(null);
      setEmpForm({ name: '', email: '', password: '', departmentId: undefined });
      loadData();
    } catch (error) {
      console.error('Failed to save employee:', error);
    }
  };

  const handleCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_CSV_FILE_SIZE) {
      alert('The import file is too large. Please keep it under 1MB.');
      e.target.value = '';
      return;
    }
    setCsvFileName(file.name);
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = (ev.target?.result as string) || '';
      const emails = text
        .split(/[\r\n,;]+/)
        .map(s => s.trim().toLowerCase())
        .filter(s => s.includes('@') && s.includes('.') && s.length <= 100);
      const unique = Array.from(new Set(emails));
      if (unique.length > MAX_IMPORT_EMAILS) {
        alert(`At most ${MAX_IMPORT_EMAILS} emails can be imported at once. Please split the file.`);
        setCsvEmails([]);
        setCsvFileName('');
        return;
      }
      setCsvEmails(unique);
      setImportResult(null);
    };
    reader.readAsText(file);
  };

  const handleCsvImport = async () => {
    if (csvEmails.length === 0) return;
    setImporting(true);
    setImportResult(null);
    try {
      const res = await userApi.batchImportUsers(csvEmails, ORG_ID);
      setImportResult({ totalRequested: res.totalRequested, totalCreated: res.totalCreated, skipped: res.skipped });
      loadData();
    } catch (error) {
      console.error('CSV import failed:', error);
      alert('Import failed. Please check the console for details.');
    } finally {
      setImporting(false);
    }
  };

  const resetCsvModal = () => {
    setShowCsvModal(false);
    setCsvEmails([]);
    setCsvFileName('');
    setImportResult(null);
    setImporting(false);
  };

  const handleDeleteEmp = async (id: number) => {
    if (!confirm('Are you sure you want to delete this employee?')) return;
    try {
      await userApi.deleteUser(id);
      loadData();
    } catch (error) {
      console.error('Failed to delete employee:', error);
    }
  };

  const openEditEmp = (emp: UserResponse) => {
    setEditingEmp(emp);
    setEmpForm({
      name: emp.name,
      email: emp.email,
      password: '',
      departmentId: emp.departmentId || undefined,
    });
    setShowEmpModal(true);
  };

  const buildTree = (depts: DepartmentResponse[]): DepartmentTreeNode[] => {
    const deptMap = new Map<number, DepartmentTreeNode>();
    const roots: DepartmentTreeNode[] = [];

    depts.forEach(dept => {
      deptMap.set(dept.id, { ...dept, children: [] });
    });

    depts.forEach(dept => {
      const node = deptMap.get(dept.id)!;
      if (dept.parentDepartmentId && deptMap.has(dept.parentDepartmentId)) {
        deptMap.get(dept.parentDepartmentId)!.children.push(node);
      } else {
        roots.push(node);
      }
    });

    return roots;
  };

  const toggleDept = (id: number) => {
    setExpandedDepts(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSaveOrg = async () => {
    try {
      await organizationApi.updateOrganization(ORG_ID, orgForm);
      setEditingOrg(false);
      loadData();
    } catch (error) {
      console.error('Failed to update organization:', error);
    }
  };

  const handleSaveDept = async () => {
    try {
      if (editingDept) {
        await organizationApi.updateDepartment(editingDept.id, deptForm);
      } else {
        await organizationApi.createDepartment(ORG_ID, deptForm);
      }
      setShowDeptModal(false);
      setEditingDept(null);
      setDeptForm({ name: '', description: '', parentDepartmentId: undefined });
      loadData();
    } catch (error) {
      console.error('Failed to save department:', error);
    }
  };

  const handleDeleteDept = async (id: number) => {
    if (!confirm('Are you sure you want to delete this department?')) return;
    try {
      await organizationApi.deleteDepartment(id);
      loadData();
    } catch (error) {
      console.error('Failed to delete department:', error);
    }
  };

  const openEditDept = (dept: DepartmentTreeNode) => {
    setEditingDept(dept);
    setDeptForm({
      name: dept.name,
      description: dept.description || '',
      parentDepartmentId: dept.parentDepartmentId || undefined,
    });
    setShowDeptModal(true);
  };

  const getAllDepartments = (nodes: DepartmentTreeNode[]): DepartmentTreeNode[] => {
    const result: DepartmentTreeNode[] = [];
    const stack = [...nodes];
    while (stack.length > 0) {
      const node = stack.pop()!;
      result.push(node);
      stack.push(...node.children);
    }
    return result;
  };

  const flattenTree = (nodes: DepartmentTreeNode[], depth = 0): Array<{ node: DepartmentTreeNode; depth: number }> => {
    const result: Array<{ node: DepartmentTreeNode; depth: number }> = [];
    nodes.forEach(node => {
      result.push({ node, depth });
      if (expandedDepts[node.id]) {
        result.push(...flattenTree(node.children, depth + 1));
      }
    });
    return result;
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (authError) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-lg p-4">
        <p className="text-red-700">{authError}</p>
        <button
          onClick={() => {
            setAuthError(null);
            loadData();
          }}
          className="mt-2 text-sm text-blue-600 hover:text-blue-700"
        >
          Try again
        </button>
      </div>
    );
  }

  const flatDepts = flattenTree(departments);

  return (
    <div className="space-y-6">
      <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
        <p className="text-sm text-blue-800">
          <strong>Note:</strong> Organization settings are only visible to administrators.
        </p>
      </div>

      <section>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-gray-600" />
            <h2 className="text-lg font-semibold text-gray-800">Organization Information</h2>
          </div>
          {!editingOrg ? (
            <button
              onClick={() => setEditingOrg(true)}
              className="flex items-center gap-1 text-sm text-blue-600 hover:text-blue-700"
            >
              <Pencil className="w-4 h-4" />
              Edit
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                onClick={() => setEditingOrg(false)}
                className="text-sm text-gray-500 hover:text-gray-700"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveOrg}
                className="text-sm bg-blue-600 text-white px-3 py-1 rounded hover:bg-blue-700"
              >
                Save
              </button>
            </div>
          )}
        </div>

        {editingOrg ? (
          <div className="bg-gray-50 rounded-lg p-4 space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Organization Name</label>
              <input
                type="text"
                value={orgForm.name}
                onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
              <textarea
                value={orgForm.description}
                onChange={(e) => setOrgForm({ ...orgForm, description: e.target.value })}
                rows={3}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Website</label>
              <input
                type="text"
                value={orgForm.website}
                onChange={(e) => setOrgForm({ ...orgForm, website: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
        ) : (
          <div className="bg-gray-50 rounded-lg p-4">
            <h3 className="text-xl font-semibold text-gray-800 mb-2">{organization?.name || 'N/A'}</h3>
            <p className="text-gray-600 mb-2">{organization?.description || 'No description'}</p>
            {organization?.website && (
              <a href={organization.website} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:text-blue-700 text-sm">
                {organization.website}
              </a>
            )}
          </div>
        )}
      </section>

      <section>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Network className="w-5 h-5 text-gray-600" />
            <h2 className="text-lg font-semibold text-gray-800">Organization Structure</h2>
          </div>
          <button
            onClick={() => {
              setEditingDept(null);
              setDeptForm({ name: '', description: '', parentDepartmentId: undefined });
              setShowDeptModal(true);
            }}
            className="flex items-center gap-1 text-sm bg-blue-600 text-white px-3 py-1.5 rounded-lg hover:bg-blue-700"
          >
            <Plus className="w-4 h-4" />
            Add Department
          </button>
        </div>

        <div className="bg-gray-50 rounded-lg p-4">
          {flatDepts.length === 0 ? (
            <p className="text-gray-500 text-sm">No departments yet. Add your first department to build the organization structure.</p>
          ) : (
            <div className="space-y-1">
              {flatDepts.map(({ node, depth }) => (
                <div
                  key={node.id}
                  className="flex items-center gap-2 py-2 px-3 rounded-lg hover:bg-gray-100 group"
                  style={{ paddingLeft: `${depth * 24 + 12}px` }}
                >
                  {node.children.length > 0 ? (
                    <button onClick={() => toggleDept(node.id)} className="text-gray-400 hover:text-gray-600">
                      {expandedDepts[node.id] ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    </button>
                  ) : (
                    <span className="w-4" />
                  )}
                  <span className="flex-1 font-medium text-gray-800">{node.name}</span>
                  <span className="text-sm text-gray-500">{node.description}</span>
                  <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 transition-opacity">
                    <button onClick={() => openEditDept(node)} className="p-1 text-gray-400 hover:text-blue-600">
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button onClick={() => handleDeleteDept(node.id)} className="p-1 text-gray-400 hover:text-red-600">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-gray-600" />
            <h2 className="text-lg font-semibold text-gray-800">Employees</h2>
            <span className="text-sm text-gray-500">({employees.length})</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setEditingEmp(null);
                setEmpForm({ name: '', email: '', password: '', departmentId: undefined });
                setShowEmpModal(true);
              }}
              className="flex items-center gap-1 text-sm bg-blue-600 text-white px-3 py-1.5 rounded-lg hover:bg-blue-700"
            >
              <Plus className="w-4 h-4" />
              Add Employee
            </button>
            <button
              onClick={() => { resetCsvModal(); setShowCsvModal(true); }}
              className="flex items-center gap-1 text-sm bg-gray-600 text-white px-3 py-1.5 rounded-lg hover:bg-gray-700"
            >
              <Upload className="w-4 h-4" />
              Import CSV
            </button>
          </div>
        </div>

        <div className="bg-gray-50 rounded-lg p-4">
          {employees.length === 0 ? (
            <p className="text-gray-500 text-sm">No employees found in this organization.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="text-left text-sm text-gray-500 border-b border-gray-200">
                    <th className="pb-2 font-medium">Name</th>
                    <th className="pb-2 font-medium">Email</th>
                    <th className="pb-2 font-medium">Department</th>
                    <th className="pb-2 font-medium">Role</th>
                    <th className="pb-2 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {employees.map((emp) => (
                    <tr key={emp.id} className="border-b border-gray-100 last:border-0 hover:bg-gray-100">
                      <td className="py-2">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 bg-blue-100 rounded-full flex items-center justify-center text-sm font-medium text-blue-600">
                            {emp.name.charAt(0)}
                          </div>
                          <span className="font-medium text-gray-800">{emp.name}</span>
                        </div>
                      </td>
                      <td className="py-2 text-gray-600">{emp.email}</td>
                      <td className="py-2 text-gray-600">
                        {emp.departmentId
                          ? getAllDepartments(departments).find(d => d.id === emp.departmentId)?.name || '-'
                          : '-'}
                      </td>
                      <td className="py-2">
                        <span className="px-2 py-1 bg-gray-200 text-gray-700 rounded-full text-xs">
                          {emp.role}
                        </span>
                      </td>
                      <td className="py-2">
                        <div className="flex items-center gap-2">
                          <button onClick={() => openEditEmp(emp)} className="p-1 text-gray-400 hover:text-blue-600">
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button onClick={() => handleDeleteEmp(emp.id)} className="p-1 text-gray-400 hover:text-red-600">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {showDeptModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-md">
            <div className="flex items-center justify-between p-4 border-b border-gray-200">
              <h3 className="text-lg font-semibold text-gray-800">
                {editingDept ? 'Edit Department' : 'Add Department'}
              </h3>
              <button onClick={() => setShowDeptModal(false)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Department Name</label>
                <input
                  type="text"
                  value={deptForm.name}
                  onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="e.g., Engineering"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                <textarea
                  value={deptForm.description}
                  onChange={(e) => setDeptForm({ ...deptForm, description: e.target.value })}
                  rows={2}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="Department description..."
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Parent Department (Optional)</label>
                <select
                  value={deptForm.parentDepartmentId || ''}
                  onChange={(e) => setDeptForm({ ...deptForm, parentDepartmentId: e.target.value ? Number(e.target.value) : undefined })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">No parent (Root department)</option>
                  {getAllDepartments(departments).map(dept => (
                    <option key={dept.id} value={dept.id}>{dept.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 p-4 border-t border-gray-200">
              <button
                onClick={() => setShowDeptModal(false)}
                className="px-4 py-2 text-gray-600 hover:text-gray-800"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveDept}
                disabled={!deptForm.name.trim()}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {editingDept ? 'Update' : 'Create'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showEmpModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-md">
            <div className="flex items-center justify-between p-4 border-b border-gray-200">
              <h3 className="text-lg font-semibold text-gray-800">
                {editingEmp ? 'Edit Employee' : 'Add Employee'}
              </h3>
              <button onClick={() => setShowEmpModal(false)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Name</label>
                <input
                  type="text"
                  value={empForm.name}
                  onChange={(e) => setEmpForm({ ...empForm, name: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="Employee name"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
                <input
                  type="email"
                  value={empForm.email}
                  onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="employee@example.com"
                />
              </div>
              {!editingEmp && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Password</label>
                  <input
                    type="password"
                    value={empForm.password}
                    onChange={(e) => setEmpForm({ ...empForm, password: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    placeholder="Minimum 6 characters"
                  />
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Department (Optional)</label>
                <select
                  value={empForm.departmentId || ''}
                  onChange={(e) => setEmpForm({ ...empForm, departmentId: e.target.value ? Number(e.target.value) : undefined })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">No department</option>
                  {getAllDepartments(departments).map(dept => (
                    <option key={dept.id} value={dept.id}>{dept.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 p-4 border-t border-gray-200">
              <button
                onClick={() => setShowEmpModal(false)}
                className="px-4 py-2 text-gray-600 hover:text-gray-800"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveEmp}
                disabled={!empForm.name.trim() || !empForm.email.trim() || (!editingEmp && !empForm.password.trim())}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {editingEmp ? 'Update' : 'Create'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showCsvModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-lg max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between p-4 border-b border-gray-200">
              <h3 className="text-lg font-semibold text-gray-800">Import Employees from CSV</h3>
              <button onClick={resetCsvModal} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 space-y-4 overflow-y-auto flex-1">
              {!importResult && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">CSV File</label>
                    <input
                      type="file"
                      accept=".csv,.txt"
                      onChange={handleCsvFile}
                      className="w-full text-sm text-gray-600 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
                    />
                    <p className="text-xs text-gray-400 mt-1">
                      CSV format: one email per line (or comma/semicolon separated). Name = email before '@', password defaults to 123456.
                    </p>
                  </div>
                  {csvEmails.length > 0 && (
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-sm font-medium text-gray-700">
                          {csvEmails.length} email{csvEmails.length !== 1 ? 's' : ''} found
                        </span>
                        {csvFileName && <span className="text-xs text-gray-400">{csvFileName}</span>}
                      </div>
                      <div className="border border-gray-200 rounded-lg max-h-48 overflow-y-auto">
                        <table className="w-full text-sm">
                          <thead className="sticky top-0 bg-gray-50">
                            <tr className="text-left text-gray-500">
                              <th className="px-2 py-1 font-medium">Email</th>
                              <th className="px-2 py-1 font-medium">Name (auto)</th>
                            </tr>
                          </thead>
                          <tbody>
                            {csvEmails.map(email => (
                              <tr key={email} className="border-t border-gray-100">
                                <td className="px-2 py-1 text-gray-700">{email}</td>
                                <td className="px-2 py-1 text-gray-500">{email.substring(0, email.indexOf('@'))}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
              {importResult && (
                <div className="text-center py-8">
                  <div className="text-4xl mb-3">{importResult.totalCreated > 0 ? '✅' : '⚠️'}</div>
                  <p className="text-lg font-semibold text-gray-800">
                    {importResult.totalCreated} of {importResult.totalRequested} accounts created
                  </p>
                  {importResult.skipped > 0 && (
                    <p className="text-sm text-gray-500 mt-1">
                      {importResult.skipped} skipped (email already exists)
                    </p>
                  )}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 p-4 border-t border-gray-200">
              {importResult ? (
                <button onClick={resetCsvModal} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700">
                  Done
                </button>
              ) : (
                <>
                  <button onClick={resetCsvModal} className="px-4 py-2 text-gray-600 hover:text-gray-800">
                    Cancel
                  </button>
                  <button
                    onClick={handleCsvImport}
                    disabled={csvEmails.length === 0 || importing}
                    className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {importing ? 'Importing...' : `Import ${csvEmails.length || ''} Accounts`}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
