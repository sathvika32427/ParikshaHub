import { useEffect, useState } from 'react';
import { FileCheck2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { StatusText } from '../components/AppShell';
import { useAuth } from '../context/AuthContext';

export function EvaluatorPage() {
  const { setLastCorrelationId } = useAuth();
  const [answerKeys, setAnswerKeys] = useState<Array<Record<string, unknown>>>([]);
  const [objections, setObjections] = useState<Array<Record<string, unknown>>>([]);
  const [shiftId, setShiftId] = useState(1);
  const [stage, setStage] = useState<'PROVISIONAL' | 'REVISED' | 'FINAL'>('PROVISIONAL');
  const [droppedCsv, setDroppedCsv] = useState('');
  const [multiCsv, setMultiCsv] = useState('');
  const [isFinalNorm, setIsFinalNorm] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    try {
      const [ak, ob] = await Promise.all([
        apiFetch<{ answerKeys: Array<Record<string, unknown>> }>('/api/expert/answer-keys'),
        apiFetch<{ objections: Array<Record<string, unknown>> }>('/api/objections'),
      ]);
      setAnswerKeys(ak.data.answerKeys);
      setObjections(ob.data.objections);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load evaluator data');
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const publishKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setError(null);
    const droppedQuestions = droppedCsv
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 150);

    const multiCorrectQuestions: Record<string, string[]> = {};
    for (const part of multiCsv.split(',').map((s) => s.trim()).filter(Boolean)) {
      const q = Number(part);
      if (Number.isInteger(q) && q >= 1 && q <= 150) {
        multiCorrectQuestions[String(q)] = ['A', 'B'];
      }
    }

    try {
      const { data, correlationId } = await apiFetch<{ keyVersionId: string; versionNo: number }>(
        '/api/expert/answer-keys',
        {
          method: 'POST',
          body: {
            shiftId,
            stage,
            droppedQuestions,
            multiCorrectQuestions,
            scoreImmediately: true,
          },
        },
      );
      if (correlationId) setLastCorrelationId(correlationId);
      setMsg(`Published Shift ${shiftId} ${stage} key v${data.versionNo} and scored active sheets.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Key publish failed');
    }
  };

  const resolveObjection = async (id: string, resolution: 'UPHELD' | 'REJECTED') => {
    setMsg(null);
    try {
      const { correlationId } = await apiFetch(`/api/expert/objections/${id}/resolve`, {
        method: 'POST',
        body: { resolution },
      });
      if (correlationId) setLastCorrelationId(correlationId);
      setMsg(
        `Objection resolved as ${resolution}.${
          resolution === 'UPHELD' ? ' ObjectionResolved event emitted for idempotent ₹100 refund.' : ''
        }`,
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Resolution failed');
    }
  };

  const triggerNormalisation = async () => {
    setMsg(null);
    setError(null);
    try {
      const { data, correlationId } = await apiFetch<{
        versionNo: number;
        overallMean: number;
        overallSd: number;
        updatedCount: number;
      }>('/api/scoring/normalise', {
        method: 'POST',
        body: { isFinal: isFinalNorm },
      });
      if (correlationId) setLastCorrelationId(correlationId);
      setMsg(
        `Computed Normalisation v${data.versionNo}: overallMean=${Number(data.overallMean).toFixed(2)}, overallSD=${Number(data.overallSd).toFixed(2)}, candidates=${data.updatedCount}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Normalisation failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 p-6 space-y-4">
        <h1 className="text-lg font-bold text-slate-900 flex items-center gap-2">
          <FileCheck2 className="w-5 h-5 text-blue-700" />
          Subject Expert Answer Keys, Objections &amp; Z-Score Normalisation
        </h1>
        {msg && <div className="p-3 bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">{msg}</div>}
        {error && <div className="p-3 bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}

        <form onSubmit={publishKey} className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-slate-600 mb-1">Shift (1..3)</label>
            <select
              value={shiftId}
              onChange={(e) => setShiftId(Number(e.target.value))}
              className="w-full border border-slate-300 px-2.5 py-2 font-mono bg-white"
            >
              <option value={1}>Shift 1</option>
              <option value={2}>Shift 2</option>
              <option value={3}>Shift 3</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Key Stage</label>
            <select
              value={stage}
              onChange={(e) => setStage(e.target.value as 'PROVISIONAL' | 'REVISED' | 'FINAL')}
              className="w-full border border-slate-300 px-2.5 py-2 font-mono bg-white"
            >
              <option value="PROVISIONAL">PROVISIONAL</option>
              <option value="REVISED">REVISED</option>
              <option value="FINAL">FINAL</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Dropped Q# (+1 all, CSV)</label>
            <input
              type="text"
              value={droppedCsv}
              onChange={(e) => setDroppedCsv(e.target.value)}
              placeholder="e.g. 5, 19"
              className="w-full border border-slate-300 px-2.5 py-2 font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-600 mb-1">Multi-Correct A|B Q# (CSV)</label>
            <input
              type="text"
              value={multiCsv}
              onChange={(e) => setMultiCsv(e.target.value)}
              placeholder="e.g. 12, 44"
              className="w-full border border-slate-300 px-2.5 py-2 font-mono"
            />
          </div>
          <div className="md:col-span-4 flex flex-wrap items-center gap-3 pt-1">
            <button
              type="submit"
              className="px-4 py-2 bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 cursor-pointer"
            >
              Publish Answer Key &amp; Score Shift
            </button>
            <div className="flex items-center gap-2 border-l border-slate-300 pl-3">
              <label className="flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={isFinalNorm}
                  onChange={(e) => setIsFinalNorm(e.target.checked)}
                />
                <span>Final Normalisation</span>
              </label>
              <button
                type="button"
                onClick={() => void triggerNormalisation()}
                className="px-4 py-2 bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
              >
                Compute Multi-Shift Normalisation
              </button>
            </div>
          </div>
        </form>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Published Answer Key Versions</h2>
          <div className="divide-y divide-slate-200 text-xs font-mono">
            {answerKeys.map((k) => (
              <div key={String(k.id)} className="py-2 flex items-center justify-between">
                <span>
                  Shift {String(k.shift_id)} · v{String(k.version_no)} ({String(k.stage)})
                </span>
                <span className="text-slate-500">{new Date(String(k.published_at)).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Candidate Objections Queue</h2>
          <div className="divide-y divide-slate-200 text-xs">
            {objections.map((o) => (
              <div key={String(o.id)} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-mono font-semibold">
                    S{String(o.shift_id)} · Q{String(o.question_no)}
                  </div>
                  <div className="text-slate-600">{String(o.rationale)}</div>
                </div>
                {o.resolution === 'PENDING' ? (
                  <div className="flex gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void resolveObjection(String(o.id), 'UPHELD')}
                      className="px-2.5 py-1 bg-emerald-700 text-white text-[11px] cursor-pointer"
                    >
                      Uphold (Refund)
                    </button>
                    <button
                      type="button"
                      onClick={() => void resolveObjection(String(o.id), 'REJECTED')}
                      className="px-2.5 py-1 border border-red-300 text-red-700 text-[11px] cursor-pointer"
                    >
                      Reject
                    </button>
                  </div>
                ) : (
                  <StatusText
                    status={String(o.resolution)}
                    tone={o.resolution === 'UPHELD' ? 'ok' : 'error'}
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
