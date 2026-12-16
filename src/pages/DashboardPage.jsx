import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Package, ShieldCheck, AlertTriangle, Layers, Plus, QrCode, BarChart3, TrendingUp, TrendingDown } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { dashboardService } from '../api/services/dashboardService';
import { Card, Badge, Spinner } from '../components/ui';
import './DashboardPage.css';

/* ── helpers ──────────────────────────────────────────────── */

function relativeTime(timestamp) {
  const diff = Date.now() - new Date(timestamp).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'الآن';
  if (minutes < 60) return `منذ ${minutes} دقيقة`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `منذ ${hours} ساعة`;
  const days = Math.floor(hours / 24);
  return `منذ ${days} يوم`;
}

/* ── StatCard ─────────────────────────────────────────────── */

const StatCard = ({ title, value, icon: Icon, trend, trendValue, color, delay }) => {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let start = 0;
    const end = typeof value === 'number' ? value : parseInt(String(value).replace(/,/g, ''));
    if (isNaN(end)) { setCount(value); return; }

    const duration = 1500;
    const increment = end / (duration / 16);

    const timer = setInterval(() => {
      start += increment;
      if (start >= end) {
        clearInterval(timer);
        setCount(end);
      } else {
        setCount(Math.floor(start));
      }
    }, 16);

    return () => clearInterval(timer);
  }, [value]);

  return (
    <Card className={`stat-card fade-in-up color-${color}`} style={{ animationDelay: `${delay}ms` }}>
      <div className="stat-card-header">
        <div className={`stat-icon-wrapper bg-${color}`}>
          <Icon size={24} />
        </div>
        {trend && (
          <div className={`stat-trend ${trend === 'up' ? 'text-success' : 'text-danger'}`}>
            {trend === 'up' ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
            <span>{trendValue}</span>
          </div>
        )}
      </div>
      <div className="stat-card-body">
        <h3 className="stat-value">{count.toLocaleString('ar-SA')}</h3>
        <p className="stat-title">{title}</p>
      </div>
    </Card>
  );
};

/* ── DashboardPage ────────────────────────────────────────── */

export default function DashboardPage() {
  const navigate = useNavigate();
  const { user, activeCompany } = useAuth();
  const [stats, setStats] = useState(null);
  const [recentVerifications, setRecentVerifications] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const fetchDashboardData = async () => {
      try {
        setIsLoading(true);
        const [statsData, verificationsData] = await Promise.all([
          dashboardService.getStats(activeCompany?.id),
          dashboardService.getRecentVerifications(activeCompany?.id)
        ]);

        setStats(statsData);
        setRecentVerifications(verificationsData);
      } catch (error) {
        console.error('Error fetching dashboard data:', error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchDashboardData();
  }, [activeCompany?.id]);

  const today = new Intl.DateTimeFormat('ar-SA', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  }).format(new Date());

  if (isLoading) {
    return (
      <div className="dashboard-loading">
        <Spinner size="xl" />
      </div>
    );
  }

  return (
    <div className="dashboard-page">
      <header className="dashboard-welcome fade-in-up">
        <div>
          <h1 className="dashboard-greeting">مرحباً، {user?.name || 'غيث'} 👋</h1>
          <p className="dashboard-subtitle">إليك ملخص نشاط اليوم — {today}</p>
        </div>
      </header>

      <section className="stats-grid">
        <StatCard
          title="إجمالي المنتجات"
          value={stats?.totalProducts || 0}
          icon={Package}
          trend="up"
          trendValue="+12%"
          color="teal"
          delay={100}
        />
        <StatCard
          title="عمليات التحقق اليوم"
          value={stats?.verificationsToday || 0}
          icon={ShieldCheck}
          trend="up"
          trendValue="+5%"
          color="blue"
          delay={200}
        />
        <StatCard
          title="تنبيهات التزييف"
          value={stats?.counterfeitsDetected || 0}
          icon={AlertTriangle}
          trend="down"
          trendValue="-2%"
          color="red"
          delay={300}
        />
        <StatCard
          title="الدفعات النشطة"
          value={stats?.activeBatches || 0}
          icon={Layers}
          color="amber"
          delay={400}
        />
      </section>

      <div className="dashboard-content-grid">
        <section className="recent-verifications fade-in-up" style={{ animationDelay: '500ms' }}>
          <Card className="dashboard-card">
            <div className="card-header-row">
              <h2 className="card-title">آخر عمليات التحقق</h2>
              <a href="#" className="view-all-link">عرض الكل</a>
            </div>
            
            <div className="table-responsive">
              <table className="verifications-table">
                <thead>
                  <tr>
                    <th>المنتج</th>
                    <th>رمز التحقق</th>
                    <th>الحالة</th>
                    <th>الموقع</th>
                    <th>الوقت</th>
                  </tr>
                </thead>
                <tbody>
                  {recentVerifications.map((item) => (
                    <tr key={item.id}>
                      <td className="font-medium">{item.productName}</td>
                      <td className="text-muted code-cell" dir="ltr">{item.code}</td>
                      <td>
                        <Badge variant={item.status === 'authentic' ? 'success' : 'danger'}>
                          {item.status === 'authentic' ? 'أصلي' : 'مزيف'}
                        </Badge>
                      </td>
                      <td>{item.location}</td>
                      <td className="text-muted">{relativeTime(item.timestamp)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </section>

        <section className="quick-actions fade-in-up" style={{ animationDelay: '600ms' }}>
          <Card className="dashboard-card">
            <div className="card-header-row">
              <h2 className="card-title">إجراءات سريعة</h2>
            </div>
            
            <div className="actions-grid">
              <div className="action-item" onClick={() => navigate('/dashboard/products')} style={{ cursor: 'pointer' }}>
                <div className="action-icon"><Plus size={24} /></div>
                <span className="action-label">إضافة منتج</span>
              </div>
              <div className="action-item" onClick={() => navigate('/dashboard/batches')} style={{ cursor: 'pointer' }}>
                <div className="action-icon"><Layers size={24} /></div>
                <span className="action-label">إنشاء دفعة جديدة</span>
              </div>
              <div className="action-item" onClick={() => navigate('/dashboard/qr')} style={{ cursor: 'pointer' }}>
                <div className="action-icon"><QrCode size={24} /></div>
                <span className="action-label">توليد رموز QR</span>
              </div>
              <div className="action-item" onClick={() => navigate('/dashboard/analytics')} style={{ cursor: 'pointer' }}>
                <div className="action-icon"><BarChart3 size={24} /></div>
                <span className="action-label">عرض التقارير</span>
              </div>
            </div>
          </Card>
        </section>
      </div>
    </div>
  );
}
