import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  Building2,
  Crown,
  Layers,
  LayoutDashboard,
  LogOut,
  Package,
  QrCode,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { API_MODE } from '../../api/config';
import { useAuth } from '../../hooks/useAuth';
import styles from './Sidebar.module.css';

const ROLE_LABELS = {
  owner: 'مالك الشركة',
  admin: 'مدير النظام',
  manager: 'مشرف العمليات',
  staff: 'موظف',
};

const Sidebar = ({ isOpen, toggleSidebar }) => {
  const {
    user,
    logout,
    memberships = [],
    activeCompany,
    hasCompany,
    isPlatformAdmin,
    switchCompany,
  } = useAuth();
  const navigate = useNavigate();

  const tenantNavItems = [
    { name: 'لوحة التحكم', path: '/dashboard', icon: <LayoutDashboard size={20} />, end: true },
    { name: 'المنتجات', path: '/dashboard/products', icon: <Package size={20} /> },
    { name: 'الدفعات', path: '/dashboard/batches', icon: <Layers size={20} /> },
    { name: 'رموز QR', path: '/dashboard/qr', icon: <QrCode size={20} /> },
    { name: 'أحداث التحقق', path: '/dashboard/events', icon: <ShieldCheck size={20} /> },
    { name: 'التنبيهات', path: '/dashboard/alerts', icon: <Bell size={20} /> },
    { name: 'المستخدمون', path: '/dashboard/users', icon: <Users size={20} /> },
    { name: 'التحليلات', path: '/dashboard/analytics', icon: <BarChart3 size={20} /> },
    { name: 'الإعدادات', path: '/dashboard/settings', icon: <Settings size={20} /> },
  ];

  const handleNavClick = () => {
    if (typeof window !== 'undefined' && window.innerWidth <= 768 && isOpen) {
      toggleSidebar();
    }
  };

  const roleLabel = isPlatformAdmin
    ? `مدير المنصة العام${hasCompany ? ` • ${ROLE_LABELS[user?.role] || ''}` : ''}`
    : ROLE_LABELS[user?.role] || 'عضو';
  const avatarInitial = (user?.name || 'م').trim().charAt(0);

  return (
    <>
      <div
        className={`${styles.overlay} ${isOpen ? styles.overlayOpen : ''}`}
        onClick={toggleSidebar}
      />

      <aside className={`${styles.sidebar} ${isOpen ? styles.open : styles.collapsed}`}>
        <div className={styles.header}>
          <div className={styles.logo}>
            <ShieldCheck size={28} color="#10b981" />
            {isOpen && <span className={styles.logoText}>مِصداق</span>}
          </div>
          {isOpen && (
            <span className={styles.modePill}>
              {API_MODE === 'supabase' ? 'Supabase' : 'وضع تجريبي'}
            </span>
          )}
          <button
            className={styles.toggleBtnMobile}
            onClick={toggleSidebar}
            aria-label="إغلاق القائمة"
          >
            <X size={24} />
          </button>
        </div>

        <nav className={styles.nav}>
          {isOpen && (memberships.length > 0 || isPlatformAdmin) && (
            <div className={styles.companyBox}>
              <div className={styles.companyLabelRow}>
                <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <Building2 size={13} />
                  الشركة النشطة
                </span>
                <button
                  type="button"
                  className={styles.addCompanyBtn}
                  onClick={() => {
                    navigate('/onboarding');
                    handleNavClick();
                  }}
                >
                  + جديدة
                </button>
              </div>
              {memberships.length > 0 ? (
                <select
                  className={styles.companySelect}
                  value={activeCompany?.id || ''}
                  onChange={(e) => {
                    switchCompany(e.target.value);
                    handleNavClick();
                  }}
                  aria-label="تبديل الشركة النشطة"
                >
                  {memberships.map((m) => (
                    <option key={m.companyId} value={m.companyId}>
                      {m.company?.name} ({ROLE_LABELS[m.role] || m.role})
                    </option>
                  ))}
                </select>
              ) : (
                <div style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                  تعمل حالياً بوضع مدير المنصة العام
                </div>
              )}
            </div>
          )}

          <ul className={styles.navList}>
            {isPlatformAdmin && (
              <li className={styles.navItem}>
                <NavLink
                  to="/dashboard/admin"
                  onClick={handleNavClick}
                  className={({ isActive }) =>
                    `${styles.navLink} ${isActive ? styles.activeLink : ''}`
                  }
                  title={!isOpen ? 'إدارة المنصة' : ''}
                >
                  <span className={styles.navIcon}>
                    <Crown size={20} color="#f59e0b" />
                  </span>
                  {isOpen && <span className={styles.navText}>إدارة المنصة</span>}
                </NavLink>
              </li>
            )}

            {hasCompany &&
              tenantNavItems.map((item) => (
                <li key={item.path} className={styles.navItem}>
                  <NavLink
                    to={item.path}
                    end={item.end}
                    onClick={handleNavClick}
                    className={({ isActive }) =>
                      `${styles.navLink} ${isActive ? styles.activeLink : ''}`
                    }
                    title={!isOpen ? item.name : ''}
                  >
                    <span className={styles.navIcon}>{item.icon}</span>
                    {isOpen && <span className={styles.navText}>{item.name}</span>}
                  </NavLink>
                </li>
              ))}
          </ul>
        </nav>

        <div className={styles.footer}>
          <div className={styles.userInfo}>
            <div className={styles.avatar}>{avatarInitial}</div>
            {isOpen && (
              <div className={styles.userDetails}>
                <span className={styles.userName}>{user?.name || 'مستخدم'}</span>
                <span className={styles.userRole}>{roleLabel}</span>
              </div>
            )}
          </div>
          <button
            className={styles.logoutBtn}
            onClick={logout}
            title={!isOpen ? 'تسجيل الخروج' : ''}
          >
            <LogOut size={20} />
            {isOpen && <span>تسجيل الخروج</span>}
          </button>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
