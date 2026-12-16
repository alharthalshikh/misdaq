import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Lock,
  MailPlus,
  Shield,
  UserCheck,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { companyService } from '../api/services/companyService';
import { Alert, Badge, Button, Card, Input, Spinner } from '../components/ui';
import { useAuth } from '../hooks/useAuth';
import './WorkspacePages.css';

const ROLE_LABELS = {
  owner: 'مالك الشركة',
  admin: 'مدير النظام',
  manager: 'مشرف العمليات',
  staff: 'موظف',
};

const ROLE_BADGE_VARIANT = {
  owner: 'success',
  admin: 'info',
  manager: 'warning',
  staff: 'neutral',
};

const STATUS_LABELS = {
  active: { label: 'نشط', variant: 'success' },
  suspended: { label: 'موقوف', variant: 'warning' },
  revoked: { label: 'ملغى', variant: 'danger' },
  invited: { label: 'مدعو', variant: 'info' },
};

export default function UsersPage() {
  const { user, activeCompany, activeMembership } = useAuth();
  const myRole = activeMembership?.role || 'staff';
  const isOwner = myRole === 'owner';
  const isAdminOrOwner = ['owner', 'admin'].includes(myRole);

  const [members, setMembers] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState('');

  const [inviteForm, setInviteForm] = useState({ email: '', role: 'staff' });
  const [createdInviteLink, setCreatedInviteLink] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = (message, variant = 'success') => {
    setToast({ message, variant });
    setTimeout(() => setToast(null), 3800);
  };

  const loadTeam = useCallback(async () => {
    if (!activeCompany?.id) return;
    setLoading(true);
    try {
      const memList = await companyService.getMembers(activeCompany.id);
      setMembers(memList);

      if (isAdminOrOwner) {
        const invList = await companyService.getInvitations(activeCompany.id);
        setInvitations(invList);
      } else {
        setInvitations([]);
      }
    } catch (err) {
      showToast(err.message || 'تعذر تحميل بيانات الفريق', 'danger');
    } finally {
      setLoading(false);
    }
  }, [activeCompany?.id, isAdminOrOwner]);

  useEffect(() => {
    loadTeam();
  }, [loadTeam]);

  const handleInviteSubmit = async (e) => {
    e.preventDefault();
    if (!inviteForm.email.trim()) return;
    setBusyKey('invite-submit');
    setCreatedInviteLink('');
    try {
      const res = await companyService.inviteMember({
        companyId: activeCompany.id,
        email: inviteForm.email.trim(),
        role: inviteForm.role,
      });
      setInviteForm({ email: '', role: 'staff' });
      if (res?.inviteUrl) {
        setCreatedInviteLink(res.inviteUrl);
      }
      showToast('تم إنشاء الدعوة بنجاح');
      await loadTeam();
    } catch (err) {
      showToast(err.message || 'فشل إرسال الدعوة', 'danger');
    } finally {
      setBusyKey('');
    }
  };

  const handleManageMember = async (member, updates) => {
    setBusyKey(`mem-${member.membershipId}`);
    try {
      await companyService.manageMember({
        companyId: activeCompany.id,
        membershipId: member.membershipId,
        ...updates,
      });
      showToast('تم تحديث صلاحيات العضو بنجاح');
      await loadTeam();
    } catch (err) {
      showToast(err.message || 'تعذر تعديل العضوية', 'danger');
    } finally {
      setBusyKey('');
    }
  };

  const handleRevokeInvitation = async (invitationId) => {
    setBusyKey(`rev-inv-${invitationId}`);
    try {
      await companyService.revokeInvitation({
        companyId: activeCompany.id,
        invitationId,
      });
      showToast('تم إلغاء الدعوة', 'warning');
      await loadTeam();
    } catch (err) {
      showToast(err.message || 'تعذر إلغاء الدعوة', 'danger');
    } finally {
      setBusyKey('');
    }
  };

  const copyInviteUrl = () => {
    if (!createdInviteLink) return;
    navigator.clipboard.writeText(createdInviteLink);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  return (
    <div className="ws-page">
      <div className="ws-header">
        <div>
          <h1 className="ws-title">إدارة الفريق والصلاحيات</h1>
          <p className="ws-subtitle">
            التحكم بأعضاء الشركة، الأدوار الوظيفية، والدعوات الموثّقة — مع حماية خصوصية البريد الإلكتروني لغير الإدارة في قاعدة البيانات
          </p>
        </div>
        <Badge variant={ROLE_BADGE_VARIANT[myRole] || 'neutral'}>
          دورك الحالي: {ROLE_LABELS[myRole] || myRole}
        </Badge>
      </div>

      {!isAdminOrOwner && (
        <Alert variant="info" className="ws-card">
          عرض البريد الإلكتروني للأعضاء وإدارة الدعوات أو الأدوار مقتصر على <strong>مالك الشركة (Owner)</strong> و<strong>مدير النظام (Admin)</strong> وفق سياسات أمان PostgreSQL.
        </Alert>
      )}

      {isAdminOrOwner && (
        <Card className="ws-card">
          <h2 className="ws-section-title">
            <UserPlus size={20} color="#10b981" />
            <span>دعوة عضو جديد إلى {activeCompany?.name}</span>
          </h2>

          <form onSubmit={handleInviteSubmit} className="ws-filters-bar">
            <div className="ws-search-grow">
              <Input
                type="email"
                placeholder="البريد الإلكتروني للموظف (name@company.com)"
                value={inviteForm.email}
                onChange={(e) => setInviteForm((p) => ({ ...p, email: e.target.value }))}
                startIcon={<MailPlus size={18} />}
                dir="ltr"
                required
              />
            </div>

            <select
              className="ws-select"
              value={inviteForm.role}
              onChange={(e) => setInviteForm((p) => ({ ...p, role: e.target.value }))}
            >
              <option value="staff">موظف (Staff)</option>
              <option value="manager">مشرف العمليات (Manager)</option>
              {isOwner && <option value="admin">مدير النظام (Admin)</option>}
            </select>

            <Button type="submit" variant="primary" loading={busyKey === 'invite-submit'}>
              <UserPlus size={16} />
              <span>إنشاء دعوة</span>
            </Button>
          </form>

          {createdInviteLink && (
            <div
              style={{
                marginTop: '1rem',
                padding: '0.875rem 1rem',
                borderRadius: '10px',
                background: 'rgba(16, 185, 129, 0.1)',
                border: '1px solid rgba(16, 185, 129, 0.25)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                flexWrap: 'wrap',
              }}
            >
              <div style={{ fontSize: '0.85rem' }}>
                <strong>رابط الدعوة السري (يُعرض مرة واحدة):</strong>
                <div dir="ltr" style={{ fontFamily: 'monospace', marginTop: '4px', wordBreak: 'break-all' }}>
                  {createdInviteLink}
                </div>
              </div>
              <Button variant="secondary" size="sm" onClick={copyInviteUrl}>
                {copiedLink ? <Check size={15} /> : <Copy size={15} />}
                <span>{copiedLink ? 'تم النسخ' : 'نسخ الرابط'}</span>
              </Button>
            </div>
          )}
        </Card>
      )}

      <Card className="ws-card">
        <h2 className="ws-section-title">
          <Users size={20} color="#10b981" />
          <span>أعضاء الشركة ({members.length})</span>
        </h2>

        {loading ? (
          <div className="ws-loading"><Spinner size="lg" /></div>
        ) : (
          <div className="ws-table-wrap">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>العضو</th>
                  <th>البريد الإلكتروني</th>
                  <th>الدور</th>
                  <th>حالة العضوية</th>
                  {isAdminOrOwner && <th>إجراءات الإدارة</th>}
                </tr>
              </thead>
              <tbody>
                {members.map((m) => {
                  const st = STATUS_LABELS[m.status] || { label: m.status, variant: 'neutral' };
                  const canEditTarget =
                    isAdminOrOwner &&
                    (isOwner || !['owner', 'admin'].includes(m.role));

                  return (
                    <tr key={m.membershipId}>
                      <td>
                        <div style={{ fontWeight: 600 }}>
                          {m.fullName}
                          {m.userId === user?.id && (
                            <span style={{ fontSize: '0.75rem', color: '#10b981', marginInlineStart: '6px' }}>
                              (أنت)
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        {m.email ? (
                          <span dir="ltr">{m.email}</span>
                        ) : (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: 'var(--color-text-secondary)', fontSize: '0.8rem' }}>
                            <Lock size={13} />
                            محجوب لغير الإدارة
                          </span>
                        )}
                      </td>
                      <td>
                        <Badge variant={ROLE_BADGE_VARIANT[m.role] || 'neutral'}>
                          <Shield size={12} style={{ marginInlineEnd: 4 }} />
                          {ROLE_LABELS[m.role] || m.role}
                        </Badge>
                      </td>
                      <td>
                        <Badge variant={st.variant}>{st.label}</Badge>
                      </td>
                      {isAdminOrOwner && (
                        <td>
                          {canEditTarget ? (
                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                              <select
                                className="ws-select"
                                value={m.role}
                                disabled={busyKey === `mem-${m.membershipId}`}
                                onChange={(e) => handleManageMember(m, { role: e.target.value })}
                              >
                                <option value="staff">موظف</option>
                                <option value="manager">مشرف</option>
                                {isOwner && <option value="admin">مدير</option>}
                                {isOwner && <option value="owner">مالك</option>}
                              </select>

                              <select
                                className="ws-select"
                                value={m.status}
                                disabled={busyKey === `mem-${m.membershipId}`}
                                onChange={(e) => handleManageMember(m, { status: e.target.value })}
                              >
                                <option value="active">نشط</option>
                                <option value="suspended">موقوف مؤقتاً</option>
                                <option value="revoked">ملغى</option>
                              </select>
                            </div>
                          ) : (
                            <span style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
                              محمي حسب تسلسل الصلاحيات
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {isAdminOrOwner && invitations.length > 0 && (
        <Card className="ws-card">
          <h2 className="ws-section-title">
            <UserCheck size={20} color="#3b82f6" />
            <span>سجل الدعوات ({invitations.length})</span>
          </h2>
          <div className="ws-table-wrap">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>البريد المدعو</th>
                  <th>الدور</th>
                  <th>الحالة</th>
                  <th>ينتهي في</th>
                  <th>إجراء</th>
                </tr>
              </thead>
              <tbody>
                {invitations.map((inv) => (
                  <tr key={inv.id}>
                    <td dir="ltr">{inv.email}</td>
                    <td>{ROLE_LABELS[inv.role] || inv.role}</td>
                    <td>
                      <Badge
                        variant={
                          inv.status === 'accepted'
                            ? 'success'
                            : inv.status === 'pending'
                              ? 'info'
                              : 'neutral'
                        }
                      >
                        {inv.status === 'pending'
                          ? 'معلقة'
                          : inv.status === 'accepted'
                            ? 'مقبولة'
                            : inv.status === 'revoked'
                              ? 'ملغاة'
                              : 'منتهية'}
                      </Badge>
                    </td>
                    <td dir="ltr">{String(inv.expiresAt || '').slice(0, 10)}</td>
                    <td>
                      {inv.status === 'pending' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          loading={busyKey === `rev-inv-${inv.id}`}
                          onClick={() => handleRevokeInvitation(inv.id)}
                        >
                          <XCircle size={15} color="#ef4444" />
                          <span style={{ color: '#ef4444' }}>إلغاء الدعوة</span>
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {toast && (
        <div className="ws-toast">
          <Alert variant={toast.variant} dismissible onDismiss={() => setToast(null)}>
            {toast.message}
          </Alert>
        </div>
      )}
    </div>
  );
}
