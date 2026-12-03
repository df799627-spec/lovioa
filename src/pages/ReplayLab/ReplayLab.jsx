import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Clock3,
  ExternalLink,
  FileText,
  Film,
  FolderOpen,
  Image as ImageIcon,
  LoaderCircle,
  ListChecks,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import SEO from '../../components/SEO/SEO';
import { useApp } from '../../context/AppContext';
import { api } from '../../services/api';
import './ReplayLab.css';

const TOOL_DESCRIPTIONS = {
  read_workspace: '盘点当前工作区里的内容',
  read_image: '读取图片的详细信息',
  read_storyboard: '读取分镜和参考资产',
  create_storyboard: '整理出可执行的分镜',
  update_storyboard: '更新已有内容',
  delete_image: '移除指定图片',
  delete_storyboard: '移除指定分镜',
  search_skills: '寻找适合当前任务的能力',
  load_skill: '加载任务所需的能力',
  search_styles: '寻找合适的视觉风格',
  load_style: '加载视觉风格规则',
};

function normalizeReplay(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('回放数据格式不正确');
  }
  const steps = (Array.isArray(payload.steps) ? payload.steps : []).filter(step => {
    const stepNumber = Number(step?.step);
    const isLegacyInitialSnapshot = stepNumber === 0
      && !step?.tool
      && !step?.modelResponse
      && !step?.result
      && (!step?.summary || /^Step 0$|^完成这一阶段$/.test(step.summary));
    return !isLegacyInitialSnapshot;
  });
  const recordedTimeline = Array.isArray(payload.timeline) ? payload.timeline : [];
  const runStartedAt = Date.parse(payload.run?.startedAt);
  const timeline = recordedTimeline.length
    ? recordedTimeline
    : steps.map((step, index) => {
        const storedOffset = Number(step.offsetMs);
        const stepStartedAt = Date.parse(step.startedAt);
        return {
          id: step.id || `step:${step.step || index + 1}`,
          type: step.tool ? 'result' : 'message',
          step: step.step,
          offsetMs: Number.isFinite(storedOffset)
            ? storedOffset
            : Number.isFinite(runStartedAt) && Number.isFinite(stepStartedAt)
              ? Math.max(0, stepStartedAt - runStartedAt)
              : 0,
          title: stepTitle(step, index),
          text: getStepSummary(step, 2400),
          status: step.status || 'completed',
          durationMs: step.durationMs ?? null,
        };
      });
  if (!timeline.length) {
    throw new Error('这个 run 没有可回放的 step');
  }
  return {
    ...payload,
    steps,
    timeline,
    stats: {
      ...(payload.stats || {}),
      stepCount: steps.length,
      toolCallCount: steps.filter(step => Boolean(step?.tool)).length,
      eventCount: payload.stats?.eventCount ?? timeline.length,
    },
  };
}

function getTaskTitle(prompt) {
  const value = String(prompt || '').trim();
  if (!value) return '任务回放';
  const firstParagraph = value.split(/\n\s*\n/)[0].replace(/\s+/g, ' ').trim();
  if (firstParagraph.length <= 78) return firstParagraph;
  return `${firstParagraph.slice(0, 76).trim()}…`;
}

function hasRecordedVideoOutput(steps) {
  return steps.some(step => {
    const beforeVideos = Array.isArray(step.workspaceBefore?.videos)
      ? step.workspaceBefore.videos
      : [];
    const beforeIds = new Set(beforeVideos.map(video => String(
      video?.id || video?.url || video?.name || '',
    )));
    const afterVideos = Array.isArray(step.workspaceAfter?.videos)
      ? step.workspaceAfter.videos
      : [];
    return afterVideos.some(video => (
      video?.url
      && !beforeIds.has(String(video?.id || video?.url || video?.name || ''))
    ));
  });
}

function getHashStepIndex(length) {
  const match = window.location.hash.match(/(?:^|#)step=(\d+)/);
  if (!match) return 0;
  return Math.max(0, Math.min(Number(match[1]) - 1, Math.max(length - 1, 0)));
}

function formatDuration(value) {
  const duration = Number(value);
  if (!Number.isFinite(duration)) return '--';
  return duration < 1000 ? `${Math.round(duration)}ms` : `${(duration / 1000).toFixed(duration >= 10000 ? 1 : 2)}s`;
}

function cleanReplayText(value) {
  return String(value || '')
    .replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, ' ')
    .replace(/<\/?(?:name|arguments|summary|tool_call)>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getStepSummary(step, maxLength = 220) {
  const text = cleanReplayText(step?.summary || step?.modelResponse || '');
  if (!text) return '';
  return text.length > maxLength ? `${text.slice(0, maxLength - 1).trim()}…` : text;
}

function stepTitle(step) {
  if (step?.title) return step.title;
  if (step?.tool === 'read_workspace') return '了解当前工作区';
  if (step?.tool === 'read_image') return '查看关键图片';
  if (step?.tool === 'read_storyboard') return '查看分镜内容';
  if (step?.tool === 'search_assets') return '整理相关素材';
  if (step?.tool === 'search_skills' || step?.tool === 'load_skill') return '准备任务能力';
  if (step?.tool === 'search_styles' || step?.tool === 'load_style') return '确定创作方向';
  const summary = cleanReplayText(step?.summary);
  if (/读取当前工作区|工作区.*清单/.test(summary)) return '盘点当前工作区';
  if (/完整审查结论|审查结论/.test(summary)) return '整理审查结论';
  if (/图片元数据|分镜内容/.test(summary)) return '查看关键素材';
  if (summary && summary.length <= 30) return summary;
  if (summary) return `${summary.slice(0, 28).trim()}…`;
  return step?.modelResponse ? '整理任务思路' : '完成这一阶段';
}

function stepIcon(step) {
  if (step?.tool === 'read_image') return <ImageIcon size={15} />;
  if (step?.tool === 'read_storyboard') return <FileText size={15} />;
  if (step?.tool === 'read_workspace' || step?.tool === 'search_assets') return <FolderOpen size={15} />;
  return step?.tool ? <Terminal size={15} /> : <Sparkles size={15} />;
}

function getWorkspaceItemLabel(item, fallback) {
  return item?.title || item?.name || item?.label || item?.id || fallback;
}

function getWorkspaceItemDescription(item, fallback) {
  return item?.prompt || item?.description || item?.summary || item?.scene || fallback;
}

function getWorkspaceSnapshot(step, index, replay, event) {
  const actualState = step?.workspaceAfter || step?.workspaceBefore || replay?.workspace;
  if (actualState && typeof actualState === 'object') {
    const images = Array.isArray(actualState.images) ? actualState.images : [];
    const videos = Array.isArray(actualState.videos) ? actualState.videos : [];
    const shots = Array.isArray(actualState.storyboardShots) ? actualState.storyboardShots : [];
    const referenceAssets = Array.isArray(actualState.referenceAssets)
      ? actualState.referenceAssets
      : [];
    const counts = actualState.counts || {
      images: images.length,
      videos: videos.length,
      storyboardShots: shots.length,
      referenceAssets: referenceAssets.length,
    };
    const collectionCard = ({ key, label, entries, icon, describe }) => {
      const count = Number(counts[key] ?? entries.length) || 0;
      const names = entries.slice(0, 3)
        .map((item, itemIndex) => getWorkspaceItemLabel(item, `${label} ${itemIndex + 1}`));
      return {
        kind: 'collection',
        icon,
        title: `${count} ${label}`,
        body: names.join('、') || (count ? `记录了 ${count} 项内容` : `还没有${label}`),
        meta: label,
        items: entries.slice(0, 4).map((item, itemIndex) => ({
          title: getWorkspaceItemLabel(item, `${label} ${itemIndex + 1}`),
          description: getWorkspaceItemDescription(item, describe),
          url: item?.url || item?.src || item?.thumbnailUrl || item?.imageUrl || '',
        })),
      };
    };
    const cards = [
      collectionCard({
        key: 'images',
        label: '张图片',
        entries: images,
        icon: <ImageIcon size={15} />,
        describe: '工作区图片',
      }),
      collectionCard({
        key: 'videos',
        label: '个视频',
        entries: videos,
        icon: <Film size={15} />,
        describe: '工作区视频',
      }),
      collectionCard({
        key: 'storyboardShots',
        label: '个分镜',
        entries: shots,
        icon: <ListChecks size={15} />,
        describe: '工作区分镜',
      }),
      collectionCard({
        key: 'referenceAssets',
        label: '个参考资产',
        entries: referenceAssets,
        icon: <Sparkles size={15} />,
        describe: '工作区参考资产',
      }),
    ];
    return {
      title: '当前工作区',
      subtitle: event?.type === 'step'
        ? `开始「${stepTitle(step, index)}」之前`
        : step?.tool
        ? `${stepTitle(step)}之后，工作区里的内容`
        : '任务开始前，工作区里的内容',
      cards,
    };
  }

  const resultMessage = cleanReplayText(
    step?.result?.message || step?.result?.summary || step?.modelResponse || step?.summary,
  );
  return {
    title: step?.tool ? stepTitle(step, index) : '任务过程',
    subtitle: step?.tool ? TOOL_DESCRIPTIONS[step.tool] || '这一操作的执行结果' : '这一时刻的任务内容',
    cards: [
      {
        kind: 'focus',
        icon: <Sparkles size={15} />,
        title: step?.tool ? stepTitle(step, index) : '本条记录',
        body: resultMessage || '这一步没有记录工作区快照或结果内容。',
        meta: step?.status === 'failed' ? '未完成' : '任务记录',
      },
    ],
  };
}

function StatusBadge({ status }) {
  const label = status === 'completed'
    ? '已完成'
    : status === 'failed'
      ? '失败'
      : status === 'cancelled'
        ? '已取消'
      : status === 'running'
        ? '进行中'
        : status === 'ready' || status === 'idle'
          ? '待执行'
          : status;
  return (
    <span className={`replay-lab__status replay-lab__status--${status}`}>
      {status === 'completed' ? <CheckCircle2 size={13} /> : status === 'failed' ? <X size={13} /> : <Clock3 size={13} />}
      {label}
    </span>
  );
}

export default function ReplayLab() {
  const navigate = useNavigate();
  const { token: sharedToken = '' } = useParams();
  const [searchParams] = useSearchParams();
  const requestedRunId = searchParams.get('runId') || '';
  const isSharedReplay = Boolean(String(sharedToken || '').trim());
  const { currentUser, authReady } = useApp();
  const [replay, setReplay] = useState({ run: {}, steps: [], timeline: [], stats: {} });
  const [loadedReplayKey, setLoadedReplayKey] = useState('');
  const requestKey = isSharedReplay
    ? `share:${sharedToken}`
    : requestedRunId
      ? `run:${requestedRunId}`
      : '';
  const [errorState, setErrorState] = useState({ key: '', message: '' });
  const error = errorState.key === requestKey ? errorState.message : '';
  const setError = message => setErrorState({ key: requestKey, message });
  const [activeIndex, setActiveIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [shareUrl, setShareUrl] = useState('');
  const [shareNotice, setShareNotice] = useState('');
  const [sharing, setSharing] = useState(false);
  const [showcasePublished, setShowcasePublished] = useState(false);
  const [showcaseUpdating, setShowcaseUpdating] = useState(false);
  const steps = replay.steps;
  const timeline = replay.timeline;
  const activeEvent = timeline[activeIndex];
  const matchedStepIndex = activeEvent?.step === null || activeEvent?.step === undefined
    ? -1
    : steps.findIndex(step => Number(step.step) === Number(activeEvent.step));
  const eventStepIndex = matchedStepIndex >= 0
    ? matchedStepIndex
    : ['completed', 'failed'].includes(activeEvent?.type)
      ? Math.max(steps.length - 1, 0)
      : Math.min(Math.max(Number(activeEvent?.step || 1) - 1, 0), Math.max(steps.length - 1, 0));
  const activeStep = steps[eventStepIndex] || steps[0];
  const progress = timeline.length ? ((activeIndex + 1) / timeline.length) * 100 : 0;
  const run = replay.run || {};
  const workspaceStep = activeEvent?.type === 'step'
    ? { ...activeStep, workspaceAfter: null }
    : activeEvent?.type === 'message' && activeEvent.step === null
      ? { ...activeStep, workspaceBefore: replay.workspace, workspaceAfter: null }
      : activeStep;
  const workspaceSnapshot = getWorkspaceSnapshot(workspaceStep, eventStepIndex, replay, activeEvent);

  useEffect(() => {
    if (!playing || !timeline.length) return undefined;
    if (activeIndex >= timeline.length - 1) return undefined;
    const currentOffset = Number(timeline[activeIndex]?.offsetMs) || 0;
    const nextOffset = Number(timeline[activeIndex + 1]?.offsetMs) || currentOffset;
    const delay = Math.max(80, (nextOffset - currentOffset) / playbackSpeed);
    const timer = window.setTimeout(() => {
      const nextIndex = activeIndex + 1;
      setActiveIndex(nextIndex);
      if (nextIndex >= timeline.length - 1) setPlaying(false);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [activeIndex, playbackSpeed, playing, timeline]);

  useEffect(() => {
    document.querySelector('.replay-lab__step.is-active')
      ?.scrollIntoView({ block: 'nearest', behavior: playing ? 'smooth' : 'auto' });
  }, [activeIndex, playing]);

  useEffect(() => {
    if (!timeline.length) return;
    const nextHash = `#step=${activeIndex + 1}`;
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${nextHash}`);
    }
  }, [activeIndex, timeline.length]);

  useEffect(() => {
    if (!isSharedReplay) return undefined;
    let mounted = true;
    api.getAgentSharedReplay(sharedToken)
      .then(payload => {
        if (!mounted) return;
        const normalized = normalizeReplay(payload);
        setReplay(normalized);
        setLoadedReplayKey(requestKey);
        setActiveIndex(getHashStepIndex(normalized.timeline.length));
        setPlaying(false);
      })
      .catch(loadError => {
        if (!mounted) return;
        setErrorState({
          key: requestKey,
          message: loadError?.message || '这个分享链接不存在或已经过期',
        });
      });
    return () => {
      mounted = false;
    };
  }, [isSharedReplay, requestKey, sharedToken]);

  useEffect(() => {
    if (isSharedReplay || !requestedRunId || !authReady) return undefined;
    let mounted = true;
    Promise.all([
      api.getAgentRunReplay(requestedRunId),
      api.getAgentRunShowcaseStatus(requestedRunId),
    ])
      .then(([payload, showcaseStatus]) => {
        if (!mounted) return;
        const normalized = normalizeReplay(payload);
        setReplay(normalized);
        setShowcasePublished(Boolean(showcaseStatus.published));
        setLoadedReplayKey(requestKey);
        setActiveIndex(getHashStepIndex(normalized.timeline.length));
        setPlaying(false);
      })
      .catch(loadError => {
        if (mounted) {
          setErrorState({
            key: requestKey,
            message: loadError?.message || '这条任务记录暂时无法打开',
          });
        }
      });
    return () => {
      mounted = false;
    };
  }, [authReady, isSharedReplay, requestKey, requestedRunId]);

  const stats = {
    steps: replay.stats?.stepCount ?? steps.length,
    events: timeline.length,
    duration: replay.stats?.durationMs
      ?? (run.finishedAt && run.startedAt
        ? new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime()
        : null),
  };
  const loading = Boolean(requestKey && loadedReplayKey !== requestKey && !error);
  const replayReady = Boolean(requestKey && loadedReplayKey === requestKey);

  const selectEvent = (index) => {
    setActiveIndex(Math.max(0, Math.min(index, timeline.length - 1)));
    setPlaying(false);
  };

  const openWorkspace = () => {
    if (!run.id) {
      setError('当前任务没有关联工作区');
      return;
    }
    navigate(`/workspace?replayRun=${encodeURIComponent(run.id)}&replayStep=${encodeURIComponent(activeEvent?.step || activeStep?.step || 1)}`);
  };

  const createShareLink = async () => {
    if (isSharedReplay || !run.id || sharing) return;
    if (!currentUser) {
      setError('登录后才能分享这条任务');
      return;
    }
    setSharing(true);
    setError('');
    setShareNotice('');
    try {
      const payload = await api.createAgentRunShare(run.id);
      const nextUrl = `${window.location.origin}${payload.sharePath}`;
      setShareUrl(nextUrl);
      try {
        await navigator.clipboard.writeText(nextUrl);
        setShareNotice('链接已复制，可以发给别人查看');
      } catch {
        setShareNotice('链接已生成，请手动复制下面的地址');
      }
    } catch (shareError) {
      setError(shareError?.message || '分享链接创建失败');
    } finally {
      setSharing(false);
    }
  };

  const toggleHomepageShowcase = async () => {
    if (isSharedReplay || !run.id || showcaseUpdating) return;
    setShowcaseUpdating(true);
    setError('');
    try {
      const status = await api.setAgentRunShowcase(run.id, !showcasePublished);
      setShowcasePublished(Boolean(status.published));
    } catch (showcaseError) {
      setError(showcaseError?.message || '首页作品设置失败');
    } finally {
      setShowcaseUpdating(false);
    }
  };

  const phaseDescription = cleanReplayText(activeEvent?.text)
    || activeEvent?.title
    || getStepSummary(activeStep)
    || (activeStep?.tool ? TOOL_DESCRIPTIONS[activeStep.tool] : '正在整理这一阶段的结果');
  const completedCount = Math.min(activeIndex + 1, timeline.length);
  const completedLabel = run.status === 'completed'
    ? `${steps.length} 个阶段已完成`
    : `正在回看第 ${completedCount} 条记录`;
  const taskStatus = run.status === 'failed' ? '任务未完成' : run.status === 'running' ? '任务进行中' : '任务已完成';
  const shareUnavailable = isSharedReplay && (loading || Boolean(error) || !run.id);

  return (
    <div className="replay-lab">
      <SEO title="任务回放" description="查看任务是如何一步步完成的。" />
      <header className="replay-lab__topbar">
        <div className="replay-lab__brand">
          <span className="replay-lab__brand-mark" aria-hidden="true"><span /><span /><span /><span /></span>
          <span>PromptFolio</span>
          <span className="replay-lab__divider" />
          <span className="replay-lab__section">{isSharedReplay ? '分享的任务' : '任务回放'}</span>
        </div>
        <Link className="replay-lab__back" to="/workspace">
          <ArrowLeft size={15} />
          回到工作区
        </Link>
      </header>

      <main className="replay-lab__main">
        <section className="replay-lab__intro">
          <div>
            <p className="replay-lab__eyebrow"><Sparkles size={14} /> 任务过程</p>
            <h1>{shareUnavailable ? '打开分享的任务' : getTaskTitle(run.title || run.prompt || '任务回放')}</h1>
            <p>{shareUnavailable ? '这个分享链接当前无法读取。' : '点击左侧记录，回看任务当时的内容和工作区状态。'}</p>
          </div>
          <div className="replay-lab__intro-actions">
            {isSharedReplay ? (
              <span className="replay-lab__shared-badge"><Share2 size={13} /> 只读分享</span>
            ) : (
              <>
                {run.id && <StatusBadge status={run.status || 'completed'} />}
                {run.id && hasRecordedVideoOutput(steps) && (
                  <button
                    type="button"
                    className={`replay-lab__share-button ${showcasePublished ? 'is-published' : ''}`}
                    onClick={toggleHomepageShowcase}
                    disabled={showcaseUpdating}
                    aria-pressed={showcasePublished}
                  >
                    {showcasePublished ? <EyeOff size={14} /> : <Eye size={14} />}
                    {showcaseUpdating
                      ? '保存中'
                      : showcasePublished
                        ? '从首页撤下'
                        : '发布到首页'}
                  </button>
                )}
                <button type="button" className="replay-lab__share-button" onClick={createShareLink} disabled={sharing || !run.id}>
                  {sharing ? <LoaderCircle className="replay-lab__spin" size={14} /> : <Share2 size={14} />}
                  {sharing ? '生成中' : '分享任务'}
                </button>
                {run.id && <button type="button" className="replay-lab__open-workspace replay-lab__open-workspace--prominent" onClick={openWorkspace}>
                  <ExternalLink size={14} /> 在工作区查看
                </button>}
              </>
            )}
          </div>
        </section>

        {shareUrl && !isSharedReplay && (
          <div className="replay-lab__share-card">
            <div>
              <strong>任务分享链接</strong>
              <span>{shareNotice}</span>
            </div>
            <div className="replay-lab__share-card-actions">
              <input readOnly value={shareUrl} aria-label="任务分享链接" />
              <button type="button" onClick={async () => {
                try {
                  await navigator.clipboard.writeText(shareUrl);
                  setShareNotice('链接已复制，可以发给别人查看');
                } catch {
                  setShareNotice('复制失败，请手动复制地址');
                }
              }}>
                <Copy size={14} />
                复制
              </button>
            </div>
          </div>
        )}

        {isSharedReplay && (
          <div className="replay-lab__share-banner">
            <Share2 size={16} />
            <span>这是一个只读的任务回放。点击左侧记录可以跳到对应时刻。</span>
          </div>
        )}

        {error && (
          <div className="replay-lab__error" role="alert">
            <X size={16} />
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} aria-label="关闭错误提示"><X size={14} /></button>
          </div>
        )}

        {shareUnavailable && (
          <div className="replay-lab__share-state" aria-live="polite">
            {loading ? '正在打开分享的任务…' : '这个分享链接不可用，可能已经过期或被撤回。'}
          </div>
        )}

        {!isSharedReplay && loading && (
          <div className="replay-lab__share-state" aria-live="polite">正在打开这条任务…</div>
        )}

        {!isSharedReplay && !loading && !error && !replayReady && (
          <div className="replay-lab__share-state">
            从工作区打开一条已完成的任务后，这里会显示它的过程回放。
          </div>
        )}

        {replayReady && timeline.length > 0 && <section className="replay-lab__runbar">
          <div className="replay-lab__run-title">
            <span className="replay-lab__run-icon"><ListChecks size={16} /></span>
            <div>
              <span>{taskStatus}</span>
              <strong>{completedLabel}</strong>
            </div>
          </div>
          <p className="replay-lab__prompt">{run.prompt || '没有记录 prompt'}</p>
          <div className="replay-lab__stats">
            <span><b>{stats.steps}</b> 个阶段</span>
            <span><b>{stats.events}</b> 条记录</span>
            <span>用时 <b>{formatDuration(stats.duration)}</b></span>
          </div>
          {!isSharedReplay && (
            <button
              type="button"
              className="replay-lab__open-workspace"
              onClick={openWorkspace}
              title="打开对应工作区"
            >
              <ExternalLink size={14} />
              查看最终结果
            </button>
          )}
        </section>}

        {replayReady && timeline.length > 0 && <section className="replay-lab__workspace">
          <aside className="replay-lab__timeline">
            <div className="replay-lab__panel-heading">
              <div>
                <span className="replay-lab__panel-kicker">任务记录</span>
                <h2>一步一步完成</h2>
              </div>
              <span className="replay-lab__counter">{completedCount} / {timeline.length}</span>
            </div>
            <div className="replay-lab__step-list">
              {timeline.map((event, index) => (
                <button
                  type="button"
                  key={event.id || `${event.step}-${index}`}
                  className={`replay-lab__step ${index === activeIndex ? 'is-active' : ''} ${index < activeIndex ? 'is-past' : ''}`}
                  onClick={() => selectEvent(index)}
                >
                  <span className="replay-lab__step-marker">{index < activeIndex ? <Check size={13} /> : String(index + 1).padStart(2, '0')}</span>
                  <span className="replay-lab__step-copy">
                    <strong>{event.title || '任务记录'}</strong>
                    <span>{getStepSummary({ summary: event.text }, 150) || (event.step ? `第 ${event.step} 步` : '任务过程')}</span>
                  </span>
                  <span className="replay-lab__step-time">{formatDuration(event.offsetMs)}</span>
                </button>
              ))}
            </div>
          </aside>

          <section className="replay-lab__player">
            <div className="replay-lab__player-head">
              <div>
                <span className="replay-lab__panel-kicker">任务进度 · {activeIndex + 1}/{timeline.length}</span>
                <h2>{activeEvent?.title || stepTitle(activeStep, eventStepIndex)}</h2>
              </div>
              <StatusBadge status={activeEvent?.status || activeStep?.status || run.status || 'completed'} />
            </div>
            <div className="replay-lab__stage">
              <div className="replay-lab__workspace-head">
                <div>
                  <span className="replay-lab__stage-step">工作区状态</span>
                  <h3>{workspaceSnapshot.title}</h3>
                  <p>{workspaceSnapshot.subtitle}</p>
                </div>
                {!isSharedReplay && <button type="button" className="replay-lab__workspace-live" onClick={openWorkspace}>
                  <ExternalLink size={12} /> 跳到工作区
                </button>}
              </div>
              <div className="replay-lab__workspace-cards">
                {workspaceSnapshot.cards.map((card, cardIndex) => (
                  <article className={`replay-lab__workspace-card replay-lab__workspace-card--${card.kind}`} key={`${card.title}-${cardIndex}`}>
                    <span className="replay-lab__workspace-card-icon">{card.icon || stepIcon(activeStep)}</span>
                    <div>
                      <strong>{card.title}</strong>
                      <p>{card.body}</p>
                      <small>{card.meta}</small>
                      {card.items?.length > 0 && (
                        <div className="replay-lab__workspace-items">
                          {card.items.map((item, itemIndex) => (
                            <div className="replay-lab__workspace-item" key={`${item.title}-${itemIndex}`}>
                              {item.url ? <img src={item.url} alt="" /> : <span className="replay-lab__workspace-item-index">{String(itemIndex + 1).padStart(2, '0')}</span>}
                              <span>{item.title}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>
              <div className="replay-lab__workspace-activity">
                <Sparkles size={14} />
                <span>{phaseDescription}</span>
              </div>
              <div className="replay-lab__progress"><span style={{ width: `${progress}%` }} /></div>
              <div className="replay-lab__player-controls">
                <button type="button" onClick={() => selectEvent(activeIndex - 1)} disabled={activeIndex === 0} title="上一步" aria-label="上一步"><ChevronLeft size={18} /></button>
                <button type="button" className="is-primary" onClick={() => setPlaying(current => !current)} title={playing ? '暂停' : '播放'} aria-label={playing ? '暂停' : '播放'}>
                  {playing ? <Pause size={18} /> : <Play size={18} />}
                </button>
                <button type="button" onClick={() => selectEvent(activeIndex + 1)} disabled={activeIndex >= timeline.length - 1} title="下一步" aria-label="下一步"><ChevronRight size={18} /></button>
                <button type="button" className="replay-lab__reset" onClick={() => { setActiveIndex(0); setPlaying(false); }} title="从头开始" aria-label="从头开始"><RotateCcw size={15} /> 从头</button>
                <div className="replay-lab__speed" aria-label="回放速度">
                  {[0.5, 1, 2, 4].map(speed => (
                    <button
                      type="button"
                      key={speed}
                      className={playbackSpeed === speed ? 'is-active' : ''}
                      onClick={() => setPlaybackSpeed(speed)}
                      aria-label={`${speed} 倍速`}
                    >
                      {speed}x
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="replay-lab__player-meta">
              <span><Clock3 size={14} /> 任务进度 {formatDuration(activeEvent?.offsetMs)}</span>
              <span>{formatDuration(activeEvent?.durationMs || activeStep?.durationMs)}</span>
            </div>
          </section>

          <aside className="replay-lab__inspector">
            <div className="replay-lab__panel-heading">
              <div>
                <span className="replay-lab__panel-kicker">这一条记录</span>
                <h2>发生了什么</h2>
              </div>
            </div>
            <div className="replay-lab__phase-summary">
              <div className="replay-lab__phase-summary-icon"><Sparkles size={16} /></div>
              <p>{phaseDescription}</p>
            </div>
            <div className="replay-lab__inspector-section">
              <div className="replay-lab__detail-label">这一步带来的变化</div>
              <div className="replay-lab__result-copy">
                {cleanReplayText(
                  activeEvent?.text
                    || activeStep?.result?.message
                    || activeStep?.result?.summary
                    || activeStep?.result?.content
                    || getStepSummary(activeStep, 260),
                )
                  || '这条记录没有附带更多说明。'}
              </div>
            </div>
            <div className="replay-lab__inspector-section">
              <div className="replay-lab__detail-label">当前进度</div>
              <div className="replay-lab__mini-progress">
                <span style={{ width: `${progress}%` }} />
              </div>
              <p className="replay-lab__progress-copy">已回看 {completedCount} 条记录，共 {timeline.length} 条</p>
            </div>
          </aside>
        </section>}
      </main>
    </div>
  );
}
