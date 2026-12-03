import { useState } from 'react';
import { ChevronDown, Code2, FlaskConical, Play, RotateCcw } from 'lucide-react';
import Button from '../ui/Button';
import { Card, CardBody, CardHeader } from '../ui/Card';
import { Field, Textarea } from '../ui/Input';
import Badge from '../ui/Badge';
import { useToastActions } from '../common/Toast';
import {
  adminTestPrompt,
  type AdminModelConfig,
  type AdminPromptTestResult,
} from '../../api/admin-api';

type Target = 'prompt' | 'skill';

interface PromptTestBenchProps {
  target: Target;
  promptKey?: string;
  promptText?: string;
  skillMarkdown?: string;
  skillDomain?: 'novel' | 'comic' | 'shared';
  modelConfig?: AdminModelConfig | null;
  defaultInput?: string;
  title?: string;
  description?: string;
}

function getCandidates(config: AdminModelConfig | null | undefined, task: string) {
  const route = config?.tasks?.[task as keyof typeof config.tasks];
  const candidates = route?.model_candidates?.length
    ? route.model_candidates
    : route?.selected_models?.map((model) => ({ model_name: model, source_id: route.source_id }))
      || (route?.model_name ? [{ model_name: route.model_name, source_id: route.source_id }] : []);
  return candidates || [];
}

function taskOptions(config: AdminModelConfig | null | undefined) {
  return Object.entries(config?.tasks || {}).filter(([, route]) =>
    route?.model_name || route?.selected_models?.length || route?.model_candidates?.length,
  );
}

export default function PromptTestBench({
  target,
  promptKey,
  promptText,
  skillMarkdown,
  skillDomain = 'comic',
  modelConfig,
  defaultInput,
  title = '实时试运行',
  description = '使用当前未保存版本调用真实模型，不会发布或写入配置。',
}: PromptTestBenchProps) {
  const toast = useToastActions();
  const [inputText, setInputText] = useState(defaultInput || '请以一个具体例子执行这套规则，并说明最终产出。');
  const [variables, setVariables] = useState('{"idea":"一个雨夜重逢的悬疑短剧"}');
  const [modelTask, setModelTask] = useState('chat_orchestrator');
  const [route, setRoute] = useState('');
  const [showTrace, setShowTrace] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<AdminPromptTestResult | null>(null);

  const candidates = getCandidates(modelConfig, modelTask);
  const modelValue = route || '';
  const run = async () => {
    if (!inputText.trim()) {
      toast.warning('先填写一段测试输入');
      return;
    }
    let parsedVariables: Record<string, string> = {};
    try {
      const parsed = JSON.parse(variables || '{}');
      if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error('not object');
      parsedVariables = Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, String(value ?? '')]));
    } catch {
      toast.warning('变量必须是 JSON 对象，例如 {"idea":"..."}');
      return;
    }

    const [sourceId, ...modelParts] = modelValue.split('::');
    setRunning(true);
    const response = await adminTestPrompt({
      target,
      prompt_key: promptKey,
      prompt_text: target === 'prompt' ? promptText : undefined,
      skill_markdown: target === 'skill' ? skillMarkdown : undefined,
      input_text: inputText.trim(),
      model_task: modelTask,
      model_name: modelParts.join('::'),
      source_id: sourceId,
      skill_domain: skillDomain,
      variables: parsedVariables,
    });
    setRunning(false);
    if (response.ok && response.data) setResult(response.data);
    else toast.error(response.error || '试运行失败');
  };

  const reset = () => {
    setInputText(defaultInput || '请以一个具体例子执行这套规则，并说明最终产出。');
    setVariables('{"idea":"一个雨夜重逢的悬疑短剧"}');
    setResult(null);
    setShowTrace(false);
  };

  return (
    <Card className="admin-prompt-test-bench">
      <CardHeader
        title={<span className="admin-test-title"><FlaskConical size={16} />{title}</span>}
        description={description}
        actions={<Badge tone="warning">草稿隔离</Badge>}
      />
      <CardBody>
        <div className="admin-test-controls">
          <Field label="任务路由" htmlFor="prompt-test-task" hint="实际调用对应任务的模型配置。">
            <select id="prompt-test-task" className="admin-native-select" value={modelTask} onChange={(event) => { setModelTask(event.target.value); setRoute(''); }}>
              <option value="chat_orchestrator">对话与编排</option>
              {taskOptions(modelConfig).map(([key, task]) => <option key={key} value={key}>{key}{task?.model_name ? ` · ${task.model_name}` : ''}</option>)}
            </select>
          </Field>
          <Field label="模型 / 渠道" htmlFor="prompt-test-model" hint="留空跟随任务默认路由。">
            <select id="prompt-test-model" className="admin-native-select" value={route} onChange={(event) => setRoute(event.target.value)}>
              <option value="">任务默认模型</option>
              {candidates.map((candidate) => <option key={`${candidate.source_id || ''}:${candidate.model_name}`} value={`${candidate.source_id || ''}::${candidate.model_name}`}>{candidate.model_name}{candidate.source_id ? ` · ${candidate.source_id}` : ''}</option>)}
            </select>
          </Field>
          <Field label="测试变量" htmlFor="prompt-test-variables" hint="替换提示词中的 {变量名}，不保存。">
            <Textarea id="prompt-test-variables" rows={2} value={variables} onChange={(event) => setVariables(event.target.value)} spellCheck={false} />
          </Field>
        </div>
        <Field label="测试输入" htmlFor="prompt-test-input" hint="这段内容会作为 user message 发送给模型。">
          <Textarea id="prompt-test-input" rows={5} value={inputText} onChange={(event) => setInputText(event.target.value)} placeholder="输入一个真实任务，观察规则是否按预期生效…" />
        </Field>
        <div className="admin-row-between admin-test-actions">
          <span className="admin-text-xs admin-text-tertiary"><Code2 size={14} /> 当前内容随编辑器实时同步</span>
          <div className="admin-row">
            <Button variant="ghost" size="sm" icon={<RotateCcw size={14} />} onClick={reset}>重置测试</Button>
            <Button variant="primary" icon={<Play size={14} />} loading={running} onClick={run}>运行测试</Button>
          </div>
        </div>
        <div className={`admin-test-result${result ? ' has-result' : ''}`}>
          {result ? (
            <>
              <div className="admin-test-result-head">
                <div className="admin-row admin-wrap"><Badge tone="success">已完成</Badge><span className="admin-text-xs admin-text-secondary">{result.model_name} · {result.source_id || '默认渠道'} · {result.latency_ms} ms</span></div>
                <button type="button" className="admin-test-trace-toggle" onClick={() => setShowTrace((value) => !value)}>{showTrace ? '收起实际请求' : '查看实际请求'}<ChevronDown size={14} className={showTrace ? 'is-open' : ''} /></button>
              </div>
              <pre className="admin-test-output">{result.output}</pre>
              {showTrace && <div className="admin-test-trace"><div><strong>System</strong><pre>{result.system_prompt}</pre></div><div><strong>User</strong><pre>{result.user_prompt}</pre></div></div>}
            </>
          ) : <div className="admin-ai-empty"><FlaskConical size={20} /><span>运行一次测试，结果会显示在这里</span></div>}
        </div>
      </CardBody>
    </Card>
  );
}
