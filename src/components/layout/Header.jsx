import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bell, Menu, Moon, Search, Sun } from 'lucide-react';
import { dashboardService } from '../../api/services/dashboardService';
import { useAuth } from '../../hooks/useAuth';
import { useTheme } from '../../hooks/useTheme';
import styles from './Header.module.css';

const Header = ({ toggleSidebar }) => {
  const { isDark, toggleTheme } = useTheme();
  const { user, activeCompany } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchValue, setSearchValue] = useState('');
  const [openAlertsCount, setOpenAlertsCount] = useState(0);

  useEffect(() => {
    let active = true;
    if (!activeCompany?.id) {
      setOpenAlertsCount(0);
      return;
    }

    dashboardService
      .getStats(activeCompany.id)
      .then((res) => {
        if (active) {
          setOpenAlertsCount(Number(res?.openAlerts || 0));
        }
      })
      .catch(() => {
        if (active) setOpenAlertsCount(0);
      });

    return () => {
      active = false;
    };
  }, [activeCompany?.id, location.pathname]);

  const getPageTitle = () => {
    const p = location.pathname;
    if (p.includes('/admin')) return 'إدارة المنصة';
    if (p.includes('/products')) return 'المنتجات';
    if (p.includes('/batches')) return 'دفعات الإنتاج';
    if (p.includes('/qr')) return 'استوديو رموز QR';
    if (p.includes('/events')) return 'أحداث التحقق';
    if (p.includes('/alerts')) return 'التنبيهات الأمنية';
    if (p.includes('/users')) return 'إدارة الفريق';
    if (p.includes('/analytics')) return 'التحليلات والتقارير';
    if (p.includes('/settings')) return 'الإعدادات';
    if (p.includes('/onboarding')) return 'إعداد الشركة';
    return 'لوحة التحكم';
  };

  const handleQuickSearch = (e) => {
    if (e.key !== 'Enter') return;
    const q = searchValue.trim();
    if (!q) return;
    const upper = q.toUpperCase();
    if (upper.startsWith('MSDQ-') || upper.startsWith('MISDAQ-') || upper.startsWith('BSHAR-')) {
      navigate(`/verify/${encodeURIComponent(upper)}`);
    } else {
      navigate(`/dashboard/products?search=${encodeURIComponent(q)}`);
    }
    setSearchValue('');
  };

  const avatarInitial = (user?.name || 'م').trim().charAt(0);

  return (
    <header className={styles.header}>
      <div className={styles.leftSection}>
        <button className={styles.menuBtn} onClick={toggleSidebar} aria-label="تبديل القائمة">
          <Menu size={24} />
        </button>

        <div className={styles.breadcrumb}>
          <span>{activeCompany?.name || 'مِصداق'}</span>
          <span>/</span>
          <span className={styles.current}>{getPageTitle()}</span>
        </div>
      </div>

      <div className={styles.rightSection}>
        <div className={styles.searchBox}>
          <Search size={18} className={styles.searchIcon} />
          <input
            type="text"
            value={searchValue}
            onChange={(e) => setSearchValue(e.target.value)}
            onKeyDown={handleQuickSearch}
            placeholder="بحث بمنتج أو فحص MSDQ-..."
            className={styles.searchInput}
          />
        </div>

        <button
          className={styles.iconBtn}
          onClick={toggleTheme}
          title={isDark ? 'الوضع المضيء' : 'الوضع الليلي'}
        >
          {isDark ? <Sun size={20} /> : <Moon size={20} />}
        </button>

        <button
          className={styles.iconBtn}
          onClick={() => navigate('/dashboard/alerts')}
          title="التنبيهات"
        >
          <Bell size={20} />
          {openAlertsCount > 0 && (
            <span className={styles.badge}>
              {openAlertsCount > 9 ? '9+' : openAlertsCount}
            </span>
          )}
        </button>

        <div
          className={styles.avatarDropdown}
          onClick={() => navigate('/dashboard/settings')}
          title="إعدادات الحساب والشركة"
        >
          <div className={styles.avatar}>{avatarInitial}</div>
        </div>
      </div>
    </header>
  );
};

export default Header;
