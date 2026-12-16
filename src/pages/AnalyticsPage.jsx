import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, Globe2, Package, ShieldCheck, TrendingUp } from 'lucide-react';
import { analyticsService } from '../api/services/analyticsService';
import { Badge, Card, Spinner } from '../components/ui';
import { useAuth } from '../hooks/useAuth';
import './WorkspacePages.css';

const RESULT_LABELS = {
  valid: 'أصلي (أول مسح)',
  repeated: 'مسح متكرر',
  revoked: 'رمز ملغى',
  expired: 'منتهي الصلاحية',
  product_inactive: 'منتج معطل',
  company_suspended: 'شركة موقوفة',
};

export default function AnalyticsPage() {
  const { activeCompany } = useAuth();
  const [days, setDays] = useState(14);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    if (!activeCompany?.id) return;
    setLoading(true);
    analyticsService
      .getSummary(days, activeCompany.id)
      .then((res) => {
        if (active) setData(res);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [days, activeCompany?.id]);

  const totals = useMemo(() => {
    const series = data?.timeseries || [];
    return series.reduce(
      (acc, d) => {
        acc.total += Number(d.total || 0);
        acc.valid += Number(d.valid || 0);
        acc.repeated += Number(d.repeated || 0);
        acc.flagged += Number(d.flagged || 0);
        return acc;
      },
      { total: 0, valid: 0, repeated: 0, flagged: 0 }
    );
  }, [data]);

  const maxDayTotal = useMemo(() => {
    const series = data?.timeseries || [];
    return Math.max(1, ...series.map((d) => Number(d.total || 0)));
  }, [data]);

  return (
    <div className="ws-page">
      <div className="ws-header">
        <div>
          <h1 className="ws-title">التحليلات ومؤشرات الأداء</h1>
          <p className="ws-subtitle">
            توزيع عمليات التحقق عبر الزمن، التغطية الجغرافية، والمنتجات الأكثر فحصاً
          </p>
        </div>

        <select
          className="ws-select"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          aria-label="الفترة الزمنية"
        >
          <option value={7}>آخر 7 أيام</option>
          <option value={14}>آخر 14 يوماً</option>
          <option value={30}>آخر 30 يوماً</option>
          <option value={90}>آخر 90 يوماً</option>
        </select>
      </div>

      {loading ? (
        <div className="ws-loading"><Spinner size="lg" /></div>
      ) : (
        <>
          <div className="ws-stats-grid">
            <Card className="ws-stat-card">
              <div className="ws-stat-icon teal"><TrendingUp size={22} /></div>
              <div className="ws-stat-body">
                <span className="ws-stat-label">عمليات الفحص ({days} يوم)</span>
                <span className="ws-stat-value">{totals.total.toLocaleString('ar-SA')}</span>
              </div>
            </Card>
            <Card className="ws-stat-card">
              <div className="ws-stat-icon green"><ShieldCheck size={22} /></div>
              <div className="ws-stat-body">
                <span className="ws-stat-label">تحقق أولي سليم</span>
                <span className="ws-stat-value">{totals.valid.toLocaleString('ar-SA')}</span>
              </div>
            </Card>
            <Card className="ws-stat-card">
              <div className="ws-stat-icon amber"><BarChart3 size={22} /></div>
              <div className="ws-stat-body">
                <span className="ws-stat-label">فحص متكرر</span>
                <span className="ws-stat-value">{totals.repeated.toLocaleString('ar-SA')}</span>
              </div>
            </Card>
            <Card className="ws-stat-card">
              <div className="ws-stat-icon red"><Package size={22} /></div>
              <div className="ws-stat-body">
                <span className="ws-stat-label">حالات مرصودة</span>
                <span className="ws-stat-value">{totals.flagged.toLocaleString('ar-SA')}</span>
              </div>
            </Card>
          </div>

          <Card className="ws-card">
            <h2 className="ws-section-title">
              <BarChart3 size={20} color="#10b981" />
              <span>التوزيع اليومي لعمليات التحقق</span>
            </h2>

            <div style={{ width: '100%', overflowX: 'auto' }}>
              <svg
                viewBox={`0 0 ${Math.max(560, (data?.timeseries?.length || 7) * 38)} 210`}
                style={{ width: '100%', minWidth: '520px', height: '210px', display: 'block' }}
              >
                {(data?.timeseries || []).map((point, idx) => {
                  const barWidth = 20;
                  const gap = 38;
                  const x = 16 + idx * gap;
                  const totalH = Math.round((Number(point.total || 0) / maxDayTotal) * 145);
                  const validH = Math.round((Number(point.valid || 0) / maxDayTotal) * 145);
                  const repeatedH = Math.round((Number(point.repeated || 0) / maxDayTotal) * 145);
                  const flaggedH = Math.max(0, totalH - validH - repeatedH);
                  const baseY = 170;

                  return (
                    <g key={point.day}>
                      <title>
                        {`${point.day}: إجمالي ${point.total} (سليم ${point.valid} | متكرر ${point.repeated} | مرصود ${point.flagged})`}
                      </title>
                      <rect
                        x={x}
                        y={baseY - 145}
                        width={barWidth}
                        height={145}
                        rx="4"
                        fill="rgba(148, 163, 184, 0.08)"
                      />
                      {validH > 0 && (
                        <rect
                          x={x}
                          y={baseY - validH}
                          width={barWidth}
                          height={validH}
                          rx="4"
                          fill="#10b981"
                        />
                      )}
                      {repeatedH > 0 && (
                        <rect
                          x={x}
                          y={baseY - validH - repeatedH}
                          width={barWidth}
                          height={repeatedH}
                          rx="3"
                          fill="#f59e0b"
                        />
                      )}
                      {flaggedH > 0 && (
                        <rect
                          x={x}
                          y={baseY - totalH}
                          width={barWidth}
                          height={flaggedH}
                          rx="3"
                          fill="#ef4444"
                        />
                      )}
                      <text
                        x={x + barWidth / 2}
                        y={192}
                        textAnchor="middle"
                        fontSize="10"
                        fill="#94a3b8"
                      >
                        {String(point.day).slice(5)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </Card>

          <div className="ws-grid-2">
            <Card className="ws-card">
              <h2 className="ws-section-title">
                <ShieldCheck size={20} color="#10b981" />
                <span>توزيع نتائج التحقق</span>
              </h2>
              {(data?.resultBreakdown || []).length === 0 ? (
                <p style={{ color: 'var(--color-text-secondary)' }}>لا توجد بيانات في هذه الفترة</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {data.resultBreakdown.map((item) => {
                    const pct = totals.total
                      ? Math.round((Number(item.count) / totals.total) * 100)
                      : 0;
                    return (
                      <div key={item.result}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: '0.88rem' }}>
                          <span>{RESULT_LABELS[item.result] || item.result}</span>
                          <span><strong>{item.count}</strong> ({pct}%)</span>
                        </div>
                        <div className="ws-bar-track">
                          <div className="ws-bar-fill" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card className="ws-card">
              <h2 className="ws-section-title">
                <Globe2 size={20} color="#3b82f6" />
                <span>التوزيع الجغرافي للفحوصات</span>
              </h2>
              {(data?.countryBreakdown || []).length === 0 ? (
                <p style={{ color: 'var(--color-text-secondary)' }}>لا توجد بيانات جغرافية مسجلة</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {data.countryBreakdown.map((c) => (
                    <div
                      key={c.country_code}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '10px 12px',
                        borderRadius: '10px',
                        background: 'rgba(148, 163, 184, 0.08)',
                      }}
                    >
                      <Badge variant="info">{c.country_code}</Badge>
                      <strong>{Number(c.count).toLocaleString('ar-SA')} فحص</strong>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <Card className="ws-card">
            <h2 className="ws-section-title">
              <Package size={20} color="#10b981" />
              <span>أكثر المنتجات فحصاً</span>
            </h2>
            {(data?.topProducts || []).length === 0 ? (
              <p style={{ color: 'var(--color-text-secondary)' }}>لا توجد بيانات مسح للمنتجات خلال هذه الفترة.</p>
            ) : (
              <div className="ws-table-wrap">
                <table className="ws-table">
                  <thead>
                    <tr>
                      <th>المنتج</th>
                      <th>SKU</th>
                      <th>إجمالي الفحوصات</th>
                      <th>سليم</th>
                      <th>مرصود / متكرر</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.topProducts.map((tp) => (
                      <tr key={tp.product_id}>
                        <td><strong>{tp.product_name}</strong></td>
                        <td><span className="ws-code-pill" dir="ltr">{tp.product_sku}</span></td>
                        <td>{tp.total_scans}</td>
                        <td style={{ color: '#22c55e', fontWeight: 600 }}>{tp.valid_scans}</td>
                        <td style={{ color: '#f59e0b', fontWeight: 600 }}>{tp.flagged_scans}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
