import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowUpRight,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock3,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Copy,
  FileText,
  Film,
  Image as ImageIcon,
  Pause,
  Play,
  Share2,
  SquarePen,
  Sparkles,
} from 'lucide-react';
import SEO from '../../components/SEO/SEO';
import MarkdownMessage from '../../components/MarkdownMessage/MarkdownMessage';
import { api } from '../../services/api';
import './SharedReplay.css';

const EMPTY_LIST = [];

function formatDuration(value) {
  const milliseconds = Number(value);
  if (!Number.isFinite(milliseconds)) return '';
  if (milliseconds < 1000) return `${Math.round(milliseconds)} 毫秒`;
  return `${(milliseconds / 1000).toFixed(milliseconds >= 10000 ? 1 : 2)} 秒`;
}

function getRunStatus(status) {
  if (status === 'completed') return '任务已完成';
  if (status === 'running') return '任务进行中';
  if (status === 'cancelled') return '任务已取消';
  return '任务未完成';
}

function getReplayStatusLabel(event, run) {
  if (event?.eventType === 'user_message') return '收到任务';
  if (event?.eventType === 'tool_result') {
    if (event.status === 'completed') return '这一步已完成';
    if (event.status === 'failed') return '这一步失败';
    return '这一步状态未记录';
  }
  if (event?.eventType === 'tool_call' || event?.eventType === 'step_started') {
    return '正在执行';
  }
  if (event?.eventType === 'run_completed') return '任务已完成';
  if (event?.eventType === 'run_failed') return '任务失败';
  if (event?.eventType === 'run_cancelled') return '任务已取消';
  if (event?.eventType === 'model_response') return '已生成答复';
  return getRunStatus(run?.status);
}

function formatElapsed(value) {
  const milliseconds = Number(value);
  if (!Number.isFinite(milliseconds) || milliseconds < 0) return '0:00';
  const seconds = Math.floor(milliseconds / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function getHashStepIndex(hash, length) {
  const match = String(hash || '').match(/(?:^|#)step=(\d+)/);
  if (!match) return 0;
  return Math.max(0, Math.min(Number(match[1]) - 1, Math.max(length - 1, 0)));
}

function getReplayIndices(messages, timeline) {
  return [...new Set(messages.flatMap(message => (
    Array.isArray(message.actions)
      ? message.actions.map(action => Number(action.timelineIndex))
      : []
  )).filter(index => Number.isInteger(index) && index >= 0 && index < timeline.length))]
    .sort((left, right) => left - right);
}

function getReplayPosition(index, replayIndices) {
  if (!replayIndices.length) return 0;
  const exactIndex = replayIndices.indexOf(index);
  if (exactIndex >= 0) return exactIndex;
  const nextIndex = replayIndices.findIndex(itemIndex => itemIndex > index);
  return nextIndex >= 0 ? nextIndex : replayIndices.length - 1;
}

function ActionOutput({ output }) {
  const description = output.description && (
    <p className="shared-replay__output-description">{output.description}</p>
  );

  if (output.type === 'image' && output.url) {
    return (
      <a
        className="shared-replay__output shared-replay__output--media"
        href={output.url}
        target="_blank"
        rel="noreferrer"
      >
        <img src={output.url} alt={output.title} loading="lazy" />
        <span>{output.title}</span>
        {description}
      </a>
    );
  }

  if (output.type === 'video' && output.url) {
    return (
      <div className="shared-replay__output shared-replay__output--media">
        <video src={output.url} controls preload="metadata" aria-label={output.title} />
        <span>{output.title}</span>
        {description}
      </div>
    );
  }

  if (output.type === 'file' && output.url) {
    return (
      <a
        className="shared-replay__output shared-replay__output--file"
        href={output.url}
        target="_blank"
        rel="noreferrer"
      >
        <FileText size={17} />
        <span>{output.title}</span>
        {description}
        <ArrowUpRight size={15} />
      </a>
    );
  }

  const Icon = ['storyboard', 'video'].includes(output.type)
    ? Film
    : output.type === 'reference'
      ? Sparkles
      : output.type === 'file'
        ? FileText
        : ImageIcon;
  return (
    <div className="shared-replay__output shared-replay__output--text">
      <Icon size={16} />
      <div>
        <strong>{output.title}</strong>
        {description}
      </div>
    </div>
  );
}

function ReplayAction({ action, canReplay, isActive, onReplay, actionRef, showOutputs = true }) {
  const isFailed = action.status === 'failed';
  const isCompleted = action.status === 'completed';
  const statusLabel = isFailed ? '失败' : isCompleted ? '' : '状态未记录';
  return (
    <article className={`shared-replay__action ${isFailed ? 'is-failed' : ''}`}>
      <button
        type="button"
        className="shared-replay__action-heading"
        ref={actionRef}
        onClick={() => onReplay(action.timelineIndex)}
        disabled={!canReplay}
        aria-current={isActive ? 'step' : undefined}
        title={canReplay ? '回看这一步' : '这一步没有可回放的记录'}
      >
        <span className="shared-replay__action-check">
          {isCompleted ? <CheckCircle2 size={15} /> : <CircleAlert size={15} />}
        </span>
        <span className="shared-replay__action-title">{action.title || '完成一个操作'}</span>
        {statusLabel && (
          <span className={`shared-replay__action-state ${isFailed ? 'is-failed' : 'is-unknown'}`}>
            {statusLabel}
          </span>
        )}
        <span className="shared-replay__action-replay">{canReplay ? '回看' : '无记录'}</span>
        <ChevronRight size={14} />
      </button>
      {(action.summary || action.result) && (
        <div className="shared-replay__action-copy">
          {action.summary && <p>{action.summary}</p>}
          {action.result && action.result !== action.summary && <p>{action.result}</p>}
        </div>
      )}
      {showOutputs && action.outputs?.length > 0 && (
        <div className="shared-replay__outputs" aria-label="这一步的成果">
          {action.outputs.map((output, index) => (
            <ActionOutput
              key={`${output.type}-${output.title}-${output.url || index}`}
              output={output}
            />
          ))}
          {Number(action.outputsOmittedCount) > 0 && (
            <p className="shared-replay__outputs-note">
              另有 {action.outputsOmittedCount} 项成果未显示
            </p>
          )}
        </div>
      )}
    </article>
  );
}

function ReplayMessage({
  message,
  timeline,
  replayIndex,
  onReplay,
  activeActionRef = null,
  replayAvailable = true,
  defaultExpanded = false,
  showOutputs = true,
}) {
  const [showActions, setShowActions] = useState(defaultExpanded);

  if (message.role === 'status') {
    return (
      <div className="shared-replay__status-row">
        <span className={`shared-replay__status-icon is-${message.status || 'completed'}`}>
          {message.status === 'failed' || message.status === 'cancelled'
            ? <CircleAlert size={15} />
            : <Check size={15} />}
        </span>
        <span>{message.content}</span>
      </div>
    );
  }

  if (message.role === 'user') {
    return (
      <div className="shared-replay__message shared-replay__message--user">
        <div className="shared-replay__user-bubble">
          {message.content}
        </div>
      </div>
    );
  }

  return (
    <article className="shared-replay__message">
      <div className="shared-replay__avatar" aria-hidden="true">
        <span><span /><span /><span /><span /></span>
      </div>
      <div className="shared-replay__assistant-content">
        {message.actions?.length > 0 && (
          <div className="shared-replay__action-group">
            <div className="shared-replay__action-group-heading">
              <button
                type="button"
                className="shared-replay__action-group-toggle"
                onClick={() => setShowActions(current => !current)}
                aria-expanded={showActions}
              >
                <ChevronDown className={showActions ? '' : 'is-collapsed'} size={15} />
                <span>{message.actions.length} 个操作</span>
                <span className="shared-replay__action-group-hint">{showActions ? '收起' : '展开'}</span>
              </button>
              {replayAvailable && (
                <button
                  type="button"
                  className="shared-replay__action-group-replay"
                  onClick={() => onReplay(message.actions[0].timelineIndex)}
                >
                  <Play size={12} />
                  <span>逐步回看</span>
                </button>
              )}
            </div>
            {showActions && (
              <div className="shared-replay__action-list">
                {message.actions.map(action => {
                  const timelineIndex = Number(action.timelineIndex);
                  const canReplay = Number.isInteger(timelineIndex)
                    && timelineIndex >= 0
                    && timelineIndex < timeline.length;
                  return (
                    <ReplayAction
                      key={action.id}
                      action={action}
                      canReplay={canReplay}
                      isActive={canReplay && replayIndex === timelineIndex}
                      onReplay={onReplay}
                      actionRef={canReplay && replayIndex === timelineIndex ? activeActionRef : null}
                      showOutputs={showOutputs}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}
        {message.content && (
          <div className="shared-replay__assistant-text">
            <MarkdownMessage>{message.content}</MarkdownMessage>
          </div>
        )}
      </div>
    </article>
  );
}

function SharedReplayPlayer({
  run,
  messages,
  steps,
  timeline,
  replayIndices,
  index,
  playing,
  speed,
  onBack,
  onSelect,
  onStep,
  onTogglePlaying,
  onSpeedChange,
}) {
  const activeActionRef = useRef(null);
  const position = getReplayPosition(index, replayIndices);
  const activeIndex = replayIndices[position] ?? index;
  const event = timeline[activeIndex];
  const stepNumber = event?.step == null ? null : Number(event.step);
  const hasStepNumber = Number.isFinite(stepNumber);
  const activeStep = hasStepNumber
    ? steps.find(step => Number(step.step) === stepNumber)
    : null;
  const completedStepLimit = hasStepNumber
    ? stepNumber - (event?.eventType === 'tool_call' || event?.eventType === 'step_started' ? 1 : 0)
    : event?.eventType === 'run_completed'
      ? Number.POSITIVE_INFINITY
      : -1;
  const outputs = steps
    .filter(step => Number(step.step) <= completedStepLimit)
    .flatMap(step => Array.isArray(step.outputs) ? step.outputs : EMPTY_LIST);
  const omittedOutputCount = steps
    .filter(step => Number(step.step) <= completedStepLimit)
    .reduce((count, step) => count + (Number(step.outputsOmittedCount) || 0), 0);
  const progress = replayIndices.length > 0 ? ((position + 1) / replayIndices.length) * 100 : 0;
  const status = event?.eventType === 'tool_result'
    ? event.status
    : ['tool_call', 'step_started'].includes(event?.eventType)
      ? 'running'
      : event?.eventType === 'run_failed'
        ? 'failed'
        : event?.eventType === 'run_cancelled'
          ? 'cancelled'
          : event?.eventType === 'run_completed'
            ? 'completed'
            : event
              ? 'info'
              : run.status;
  const statusLabel = getReplayStatusLabel(event, run);

  useEffect(() => {
    activeActionRef.current?.scrollIntoView({
      block: 'nearest',
      behavior: playing ? 'smooth' : 'auto',
    });
  }, [activeIndex, playing]);

  return (
    <main className="shared-replay__replay">
      <header className="shared-replay__replay-title">
        <button type="button" className="shared-replay__replay-back" onClick={onBack}>
          <ArrowLeft size={15} />
          <span>返回任务对话</span>
        </button>
        <div className="shared-replay__replay-title-copy">
          <span className="shared-replay__replay-kicker">任务回放</span>
          <h1>{run.title || '分享的任务'}</h1>
          <p>{run.prompt || '按步骤查看这次任务的工作区变化和成果。'}</p>
        </div>
        <span className={`shared-replay__replay-status is-${status || 'unknown'}`}>
          {status === 'failed' || status === 'cancelled'
            ? <CircleAlert size={14} />
            : <CheckCircle2 size={14} />}
          {getRunStatus(run.status)}
        </span>
      </header>

      <div className="shared-replay__replay-layout">
        <aside className="shared-replay__replay-conversation">
          <div className="shared-replay__replay-panel-heading">
            <div>
              <span className="shared-replay__replay-kicker">任务过程</span>
              <h2>对话与操作</h2>
            </div>
            <span>{replayIndices.length} 步</span>
          </div>
          <div className="shared-replay__replay-thread">
            {messages.map(message => (
              <ReplayMessage
                key={message.id}
                message={message}
                timeline={timeline}
                replayIndex={activeIndex}
                onReplay={onSelect}
                activeActionRef={activeActionRef}
                replayAvailable={replayIndices.length > 0}
                defaultExpanded
                showOutputs={false}
              />
            ))}
          </div>
        </aside>

        <section className="shared-replay__replay-stage" aria-live="polite">
          <div className="shared-replay__replay-stage-heading">
            <div>
              <span className="shared-replay__replay-kicker">
                工作区 · 第 {position + 1} 步，共 {replayIndices.length} 步
              </span>
              <h2>{activeStep?.title || event?.title || '任务过程'}</h2>
            </div>
            <span className={`shared-replay__replay-status is-${status || 'unknown'}`}>
              {status === 'failed' || status === 'cancelled'
                ? <CircleAlert size={14} />
                : status === 'running'
                  ? <Clock3 size={14} />
                  : <CheckCircle2 size={14} />}
              {statusLabel}
            </span>
          </div>

          <div className="shared-replay__workspace-preview">
            {event?.text && (
              <p className="shared-replay__replay-event-copy">{event.text}</p>
            )}
            <div className="shared-replay__workspace-preview-heading">
              <div>
                <strong>本次任务成果</strong>
                <span>{outputs.length > 0 ? `${outputs.length} 项已呈现` : '随操作逐步更新'}</span>
              </div>
            </div>
            {outputs.length > 0 ? (
              <div className="shared-replay__workspace-gallery">
                <div className="shared-replay__outputs">
                  {outputs.map((output, outputIndex) => (
                    <ActionOutput
                      key={`${output.type}-${output.title}-${output.url || outputIndex}`}
                      output={output}
                    />
                  ))}
                </div>
                {omittedOutputCount > 0 && (
                  <p className="shared-replay__outputs-note">
                    另有 {omittedOutputCount} 项成果未显示
                  </p>
                )}
              </div>
            ) : (
              <div className="shared-replay__workspace-preview-empty">
                <Sparkles size={16} />
                <span>这一阶段没有新增的公开成果</span>
              </div>
            )}
          </div>

          <div className="shared-replay__replay-controls">
            <div className="shared-replay__replay-scrubber">
              <input
                type="range"
                min="0"
                max={Math.max(replayIndices.length - 1, 0)}
                step="1"
                value={position}
                onChange={event => onSelect(replayIndices[Number(event.target.value)])}
                aria-label="任务回放进度"
              />
              <div>
                <span>{formatElapsed(event?.offsetMs)}</span>
                <span>{position + 1} / {replayIndices.length}</span>
                <span>{formatElapsed(timeline[replayIndices.at(-1)]?.offsetMs)}</span>
              </div>
            </div>
            <div className="shared-replay__replay-buttons">
              <button type="button" onClick={() => onStep(-1)} disabled={position === 0} aria-label="上一步">
                <ChevronLeft size={17} />
              </button>
              <button
                type="button"
                className="is-primary"
                onClick={onTogglePlaying}
                aria-label={playing ? '暂停回放' : '播放回放'}
              >
                {playing ? <Pause size={17} /> : <Play size={17} />}
              </button>
              <button
                type="button"
                onClick={() => onStep(1)}
                disabled={position >= replayIndices.length - 1}
                aria-label="下一步"
              >
                <ChevronRight size={17} />
              </button>
              <div className="shared-replay__replay-speeds" aria-label="回放速度">
                {[0.5, 1, 2].map(value => (
                  <button
                    key={value}
                    type="button"
                    className={speed === value ? 'is-active' : ''}
                    onClick={() => onSpeedChange(value)}
                    aria-pressed={speed === value}
                  >
                    {value}x
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="shared-replay__replay-progress" aria-hidden="true">
            <span style={{ width: `${progress}%` }} />
          </div>
        </section>
      </div>
    </main>
  );
}

function LoadingView() {
  return (
    <div className="shared-replay">
      <header className="shared-replay__header">
        <div className="shared-replay__header-inner">
          <div className="shared-replay__brand">
            <span className="shared-replay__brand-mark"><span /><span /><span /><span /></span>
            <span>PromptFolio</span>
          </div>
        </div>
      </header>
      <main className="shared-replay__loading" aria-busy="true">
        <div className="shared-replay__skeleton shared-replay__skeleton--title" />
        <div className="shared-replay__skeleton shared-replay__skeleton--user" />
        <div className="shared-replay__skeleton shared-replay__skeleton--assistant" />
      </main>
    </div>
  );
}

function ErrorView({ message }) {
  return (
    <div className="shared-replay">
      <SEO title="分享任务" description="查看这条任务的执行过程。" noindex />
      <header className="shared-replay__header">
        <div className="shared-replay__header-inner">
          <Link className="shared-replay__brand" to="/">
            <span className="shared-replay__brand-mark"><span /><span /><span /><span /></span>
            <span>PromptFolio</span>
          </Link>
        </div>
      </header>
      <main className="shared-replay__error">
        <span className="shared-replay__error-icon"><CircleAlert size={22} /></span>
        <h1>这条分享暂时打不开</h1>
        <p>{message}</p>
        <Link to="/" className="shared-replay__primary-link">回到 PromptFolio</Link>
      </main>
    </div>
  );
}

export default function SharedReplay() {
  const { token = '', showcaseRunId = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [requestState, setRequestState] = useState({
    key: null,
    data: null,
    error: '',
  });
  const [copyNotice, setCopyNotice] = useState('');
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState(1);
  const replayRequestKey = showcaseRunId ? `showcase:${showcaseRunId}` : `share:${token}`;
  const loading = requestState.key !== replayRequestKey;
  const data = loading ? null : requestState.data;
  const error = loading ? '' : requestState.error;
  const messages = data?.messages || EMPTY_LIST;
  const timeline = data?.timeline || EMPTY_LIST;
  const steps = data?.steps || EMPTY_LIST;
  const replayIndices = useMemo(
    () => getReplayIndices(messages, timeline),
    [messages, timeline],
  );
  const run = data?.run || {};
  const isReplayView = new URLSearchParams(location.search).get('replay') === '1'
    || /(?:^|#)step=\d+/.test(location.hash);
  const replayIndex = getHashStepIndex(location.hash, timeline.length);
  const replayIndexRef = useRef(replayIndex);
  useLayoutEffect(() => {
    replayIndexRef.current = replayIndex;
  }, [replayIndex]);
  const actionCount = useMemo(
    () => messages.reduce((count, message) => count + (message.actions?.length || 0), 0),
    [messages],
  );

  useEffect(() => {
    let mounted = true;
    const loadReplay = showcaseRunId
      ? api.getAgentRunShowcaseReplay(showcaseRunId)
      : api.getAgentSharedReplay(token);
    loadReplay
      .then(payload => {
        if (
          !payload?.run
          || !Array.isArray(payload.messages)
          || !Array.isArray(payload.timeline)
          || !Array.isArray(payload.steps)
        ) {
          throw new Error('分享数据不完整，暂时无法显示任务内容');
        }
        if (!mounted) return;
        setRequestState({ key: replayRequestKey, data: payload, error: '' });
      })
      .catch(loadError => {
        if (!mounted) return;
        setRequestState({
          key: replayRequestKey,
          data: null,
          error: loadError?.message || (
            showcaseRunId
              ? '公开视频任务不存在或已撤下'
              : '分享链接不存在、已过期或已撤回'
          ),
        });
      });
    return () => {
      mounted = false;
    };
  }, [replayRequestKey, showcaseRunId, token]);

  useEffect(() => {
    if (!isReplayView || !replayPlaying || replayIndices.length === 0) return undefined;
    const position = getReplayPosition(replayIndex, replayIndices);
    if (position >= replayIndices.length - 1) return undefined;
    const currentOffset = Number(timeline[replayIndices[position]]?.offsetMs) || 0;
    const nextOffset = Number(timeline[replayIndices[position + 1]]?.offsetMs) || currentOffset;
    const delay = Math.max(350, (nextOffset - currentOffset) / replaySpeed);
    const timer = window.setTimeout(() => {
      const nextPosition = position + 1;
      const nextIndex = replayIndices[nextPosition];
      navigate(`${location.pathname}?replay=1#step=${nextIndex + 1}`, { replace: true });
      if (nextPosition >= replayIndices.length - 1) setReplayPlaying(false);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [isReplayView, location.pathname, navigate, replayIndex, replayIndices, replayPlaying, replaySpeed, timeline]);

  const copyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyNotice('分享链接已复制');
    } catch {
      setCopyNotice('复制失败，请手动复制地址栏里的链接');
    }
    window.setTimeout(() => setCopyNotice(''), 2600);
  };

  const openReplay = index => {
    if (!replayIndices.length) return;
    const nextIndex = Math.max(0, Math.min(Number(index) || 0, timeline.length - 1));
    replayIndexRef.current = nextIndex;
    setReplayPlaying(false);
    navigate(`${location.pathname}?replay=1#step=${nextIndex + 1}`);
  };

  const selectReplayIndex = index => {
    if (!timeline.length) return;
    const nextIndex = Math.max(0, Math.min(Number(index) || 0, timeline.length - 1));
    replayIndexRef.current = nextIndex;
    setReplayPlaying(false);
    navigate(`${location.pathname}?replay=1#step=${nextIndex + 1}`, { replace: true });
  };

  const stepReplay = offset => {
    const position = getReplayPosition(replayIndexRef.current, replayIndices);
    const nextPosition = Math.max(0, Math.min(
      position + Number(offset || 0),
      replayIndices.length - 1,
    ));
    selectReplayIndex(replayIndices[nextPosition]);
  };

  const toggleReplay = () => {
    if (!replayIndices.length) return;
    const position = getReplayPosition(replayIndexRef.current, replayIndices);
    if (position >= replayIndices.length - 1) {
      const firstIndex = replayIndices[0];
      replayIndexRef.current = firstIndex;
      navigate(`${location.pathname}?replay=1#step=${firstIndex + 1}`, { replace: true });
    }
    setReplayPlaying(current => !current);
  };

  const closeReplay = () => {
    setReplayPlaying(false);
    navigate(location.pathname, { replace: true });
  };

  useEffect(() => {
    if (!isReplayView || replayIndices.length === 0) return undefined;
    const handleKeyDown = event => {
      const target = event.target;
      if (
        target instanceof HTMLElement
        && (
          target.isContentEditable
          || target.matches('input, textarea, select, button, a, [role="button"]')
        )
      ) {
        return;
      }

      const selectPosition = nextPosition => {
        const boundedPosition = Math.max(0, Math.min(nextPosition, replayIndices.length - 1));
        const boundedIndex = replayIndices[boundedPosition];
        replayIndexRef.current = boundedIndex;
        setReplayPlaying(false);
        navigate(`${location.pathname}?replay=1#step=${boundedIndex + 1}`, { replace: true });
      };

      switch (event.key) {
        case ' ':
        case 'k':
        case 'K':
          event.preventDefault();
          if (replayPlaying) {
            setReplayPlaying(false);
          } else {
            if (getReplayPosition(replayIndexRef.current, replayIndices) >= replayIndices.length - 1) {
              replayIndexRef.current = replayIndices[0];
              navigate(`${location.pathname}?replay=1#step=${replayIndices[0] + 1}`, { replace: true });
            }
            setReplayPlaying(true);
          }
          break;
        case 'ArrowLeft':
        case 'j':
        case 'J':
          event.preventDefault();
          selectPosition(getReplayPosition(replayIndexRef.current, replayIndices) - (event.shiftKey ? 10 : 1));
          break;
        case 'ArrowRight':
        case 'l':
        case 'L':
          event.preventDefault();
          selectPosition(getReplayPosition(replayIndexRef.current, replayIndices) + (event.shiftKey ? 10 : 1));
          break;
        case 'Home':
        case '0':
          event.preventDefault();
          selectPosition(0);
          break;
        case 'End':
          event.preventDefault();
          setReplayPlaying(false);
          selectPosition(replayIndices.length - 1);
          break;
        case '1':
          event.preventDefault();
          setReplaySpeed(0.5);
          break;
        case '2':
          event.preventDefault();
          setReplaySpeed(1);
          break;
        case '3':
          event.preventDefault();
          setReplaySpeed(2);
          break;
        case '4':
          event.preventDefault();
          setReplaySpeed(4);
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isReplayView, location.pathname, navigate, replayIndices, replayPlaying]);

  if (loading) return <LoadingView />;
  if (error) return <ErrorView message={error} />;

  const startedAt = run.startedAt ? new Date(run.startedAt) : null;
  const duration = data.stats?.durationMs;

  return (
    <div className="shared-replay">
      <SEO
        title={run.title || '分享任务'}
        description="查看这条任务的执行过程和结果。"
        noindex
      />
      <header className="shared-replay__header">
        <div className="shared-replay__header-inner">
          <Link className="shared-replay__brand" to="/">
            <span className="shared-replay__brand-mark"><span /><span /><span /><span /></span>
            <span>PromptFolio</span>
          </Link>
          <p className="shared-replay__header-title">{run.title || '分享的任务'}</p>
          <div className="shared-replay__header-actions">
            <span className="shared-replay__readonly"><Share2 size={13} /> 只读分享</span>
            <button type="button" className="shared-replay__header-button" onClick={copyShareLink}>
              <Copy size={15} />
              <span>复制链接</span>
            </button>
            <Link
              className="shared-replay__header-create"
              to="/"
              title="开始新任务"
              aria-label="开始新任务"
            >
              <SquarePen size={16} />
            </Link>
          </div>
        </div>
      </header>

      {isReplayView ? (
        <SharedReplayPlayer
          run={run}
          messages={messages}
          steps={steps}
          timeline={timeline}
          replayIndices={replayIndices}
          index={replayIndex}
          playing={replayPlaying}
          speed={replaySpeed}
          onBack={closeReplay}
          onSelect={selectReplayIndex}
          onStep={stepReplay}
          onTogglePlaying={toggleReplay}
          onSpeedChange={setReplaySpeed}
        />
      ) : (
        <>
          <main className="shared-replay__main">
            <section className="shared-replay__mobile-title">
              <h1>{run.title || '分享的任务'}</h1>
              <div className="shared-replay__meta">
                <span>{getRunStatus(run.status)}</span>
                {actionCount > 0 && <span>{actionCount} 个操作</span>}
                {duration != null && Number.isFinite(Number(duration)) && (
                  <span>用时 {formatDuration(duration)}</span>
                )}
                {startedAt && !Number.isNaN(startedAt.getTime()) && (
                  <span>{startedAt.toLocaleDateString()}</span>
                )}
              </div>
            </section>

            <section className="shared-replay__thread" aria-label="任务对话与操作记录">
              {messages.length === 0 ? (
                <div className="shared-replay__empty">
                  这条任务没有可公开展示的对话或操作记录。
                </div>
              ) : messages.map(message => (
                <ReplayMessage
                  key={message.id}
                  message={message}
                  timeline={timeline}
                  replayIndex={replayIndex}
                  onReplay={openReplay}
                  replayAvailable={replayIndices.length > 0}
                />
              ))}
            </section>
          </main>

          <footer className="shared-replay__cta">
            <Link to="/" className="shared-replay__cta-link">
              <Sparkles size={16} />
              <span>用 PromptFolio 开始创作</span>
              <ArrowUpRight size={15} />
            </Link>
          </footer>
        </>
      )}

      {copyNotice && <div className="shared-replay__notice" role="status">{copyNotice}</div>}
    </div>
  );
}
