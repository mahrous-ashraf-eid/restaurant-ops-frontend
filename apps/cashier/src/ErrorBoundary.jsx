import React from 'react';

// v3.81: أي خطأ رندر بيعرض رسالة وشاشة بديلة — ممنوع الشاشة البيضا.
// قبل كده خطأ واحد في أي hook (زي React #310) كان بيمسح #root كله، والمستخدم
// بيشوف صفحة فاضية وميعرفش إن فيه عيب ولا إيه اللي حصل.
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, info: null };
  }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) {
    this.setState({ info });
    // أثر للفشل في الكونسول عشان أي حد يفتح الأدوات يلاقي السبب
    try { console.error('[screen-error]', error, info); } catch (e) {}
  }
  back = () => {
    this.setState({ error: null, info: null });
    try { if (window.location.hash) window.location.hash = ''; } catch (e) {}
  };
  render() {
    const { error, info } = this.state;
    if (!error) return this.props.children;
    const tech = [String(error && (error.message || error)), info && info.componentStack ? String(info.componentStack).split('\n').slice(0, 6).join('\n') : '']
      .filter(Boolean).join('\n\n');
    return (
      <div className="page" data-testid="screen-error">
        <div className="card" style={{ maxWidth: 720, margin: '40px auto', padding: 24 }}>
          <h2 style={{ marginBottom: 8 }}>حصل خطأ في الشاشة دي</h2>
          <p style={{ color: 'var(--muted)', marginBottom: 14 }}>
            الشاشة اللي كنت فيها وقفت. باقي البرنامج شغال وبياناتك زي ما هي — اضغط «رجوع» وكمّل من شاشة تانية،
            وابعت النص التقني اللي تحت للمالك لو اتكرر.
          </p>
          <button className="btn btn-primary" data-testid="screen-error-back" onClick={this.back}>رجوع</button>
          <pre data-testid="screen-error-tech" dir="ltr" style={{ marginTop: 16, padding: 12, background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: 'var(--fh-r-btn)', fontSize: 'var(--fh-fs-13)', whiteSpace: 'pre-wrap', maxHeight: 240, overflow: 'auto' }}>{tech || '—'}</pre>
        </div>
      </div>
    );
  }
}
