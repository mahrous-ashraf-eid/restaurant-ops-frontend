import React, { useEffect, useMemo, useState } from 'react';
import { useLang } from '../i18n.jsx';
import { api } from '../api.js';
import { useApp } from '../App.jsx';

const STATIONS = ['grill', 'fry', 'tagine', 'rice', 'soup', 'salad', 'drinks', 'dessert'];

export default function Recipes({ focusId, onFocusHandled }) {
  const { t } = useLang();
  const { showToast } = useApp();
  const [data, setData] = useState({ items: [], total: 0, missing: 0 });
  const [q, setQ] = useState('');
  const [station, setStation] = useState('');
  const [selId, setSelId] = useState(null);
  const [card, setCard] = useState(null);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try { setData(await api.get('/kitchen/recipes')); } catch (e) { showToast(e.message, true); }
  };
  useEffect(() => { load(); }, []);

  const open = async (id) => {
    try {
      const d = await api.get('/kitchen/recipes/' + id);
      setSelId(id); setCard(d);
      setDraft({
        station: d.station || '',
        prep_minutes: d.prep_minutes ?? '',
        steps: d.steps.length ? d.steps : [''],
        ingredients: d.ingredients.length ? d.ingredients.map(i => ({ name: i.name_ar, qty: i.qty ?? '', unit: i.unit || '', est: i.estimated === 1, origQty: i.qty ?? '' })) : [{ name: '', qty: '', unit: '' }],
      });
    } catch (e) { showToast(e.message, true); }
  };

  // فتح وصفة صنف جاي من كارت الأوردر في «بيتحضر»
  useEffect(() => {
    if (focusId) { open(focusId).then(() => onFocusHandled && onFocusHandled()); }
  }, [focusId]);

  const items = useMemo(() => data.items.filter(i =>
    (!station || i.station === station) &&
    (!q || (i.name_ar || '').includes(q) || (i.name_en || '').toLowerCase().includes(q.toLowerCase()))
  ), [data.items, station, q]);

  const setIng = (i, k, v) => setDraft(d => ({ ...d, ingredients: d.ingredients.map((x, ix) => ix === i ? { ...x, [k]: v } : x) }));
  const setStep = (i, v) => setDraft(d => ({ ...d, steps: d.steps.map((x, ix) => ix === i ? v : x) }));

  const save = async () => {
    if (!selId) return;
    setSaving(true);
    try {
      const r = await api.put('/kitchen/recipes/' + selId, {
        station: draft.station || null,
        prep_minutes: draft.prep_minutes === '' ? null : Number(draft.prep_minutes),
        steps: draft.steps.map(s => s.trim()).filter(Boolean),
        ingredients: draft.ingredients.filter(i => i.name.trim()).map(i => ({ name: i.name.trim(), qty: i.qty === '' ? null : Number(i.qty), unit: i.unit })),
      });
      showToast(`${t('saved')} · ${r.saved} ${t('ingredientsWord')}${r.missing ? ` · ${r.missing} ${t('missingWord')}` : ''}`);
      await open(selId); load();
    } catch (e) { showToast(e.message, true); }
    setSaving(false);
  };

  const sel = card?.product;
  return (
    <div className="rc-wrap">
      <div className="rc-side">
        <input className="rc-search" value={q} onChange={e => setQ(e.target.value)} placeholder={t('searchDish')} />
        <div className="rc-chips">
          <button className={`cat-chip${station === '' ? ' active' : ''}`} onClick={() => setStation('')}>{t('allStations')}</button>
          {STATIONS.map(s => <button key={s} className={`cat-chip${station === s ? ' active' : ''}`} onClick={() => setStation(s)}>{t('st_' + s)}</button>)}
        </div>
        <div className="rc-count">{items.length} {t('dishesWord')} · {data.missing} {t('missingQty')}</div>
        <div className="rc-list">
          {items.map(i => (
            <button key={i.id} className={`rc-item${selId === i.id ? ' active' : ''}`} onClick={() => open(i.id)}>
              <span className="rc-item-name">{i.name_ar}</span>
              <span className="rc-item-meta">
                <span className="rc-tag">{t('st_' + i.station)}</span>
                {i.missing && <span className="rc-tag miss">{t('missingWord')}</span>}
                {i.estimated && <span className="rc-tag est">{t('estimatedWord')}</span>}
              </span>
            </button>
          ))}
          {items.length === 0 && <div className="rc-empty">{t('noRecipes')}</div>}
        </div>
      </div>

      <div className="rc-card">
        {!sel && <div className="rc-empty">{t('pickDish')}</div>}
        {sel && draft && (
          <>
            <div className="rc-head">
              <h3>{sel.name_ar}</h3>
              <span className="rc-price">{sel.unit}</span>
            </div>
            <div className="rc-fields">
              <label>{t('station')}
                <select value={draft.station} onChange={e => setDraft(d => ({ ...d, station: e.target.value }))}>
                  <option value="">—</option>
                  {STATIONS.map(s => <option key={s} value={s}>{t('st_' + s)}</option>)}
                </select>
              </label>
              <label>{t('prepMinutes')}
                <input type="number" min="0" value={draft.prep_minutes} onChange={e => setDraft(d => ({ ...d, prep_minutes: e.target.value }))} />
              </label>
            </div>

            <h4 className="rc-h4">{t('ingredients')}</h4>
            <table className="rc-table">
              <thead><tr><th>{t('ingredient')}</th><th>{t('qty')}</th><th>{t('unit')}</th><th></th></tr></thead>
              <tbody>
                {draft.ingredients.map((ing, i) => (
                  <tr key={i}>
                    <td><input value={ing.name} onChange={e => setIng(i, 'name', e.target.value)} placeholder={t('ingredient')} /></td>
                    <td className="rc-qty"><input value={ing.qty} onChange={e => setIng(i, 'qty', e.target.value)} placeholder={t('missingWord')} />
                      {ing.qty === '' && ing.name.trim() && <span className="rc-tag miss">{t('missingWord')}</span>}
                      {ing.est && String(ing.qty) === String(ing.origQty) && <span className="rc-tag est">{t('estimatedWord')}</span>}</td>
                    <td><input value={ing.unit} onChange={e => setIng(i, 'unit', e.target.value)} placeholder={t('unit')} /></td>
                    <td><button className="btn btn-ghost btn-sm" onClick={() => setDraft(d => ({ ...d, ingredients: d.ingredients.filter((_, ix) => ix !== i) }))}>×</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button className="btn btn-ghost btn-sm" onClick={() => setDraft(d => ({ ...d, ingredients: [...d.ingredients, { name: '', qty: '', unit: '' }] }))}>+ {t('addIngredient')}</button>

            <h4 className="rc-h4">{t('steps')}</h4>
            <ol className="rc-steps">
              {draft.steps.map((s, i) => (
                <li key={i}>
                  <input value={s} onChange={e => setStep(i, e.target.value)} placeholder={t('stepN') + ' ' + (i + 1)} />
                  <button className="btn btn-ghost btn-sm" onClick={() => setDraft(d => ({ ...d, steps: d.steps.filter((_, ix) => ix !== i) }))}>×</button>
                </li>
              ))}
            </ol>
            <button className="btn btn-ghost btn-sm" onClick={() => setDraft(d => ({ ...d, steps: [...d.steps, ''] }))}>+ {t('addStep')}</button>

            <div className="rc-actions">
              <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? t('saving') : t('save')}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
