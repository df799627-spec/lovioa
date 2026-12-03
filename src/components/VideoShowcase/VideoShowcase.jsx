import { useEffect, useState } from 'react';
import { ArrowUpRight, CircleAlert, Film, Play } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api';
import './VideoShowcase.css';

export default function VideoShowcase() {
  const [state, setState] = useState({
    loading: true,
    videos: [],
    error: '',
  });

  useEffect(() => {
    let active = true;
    api.getAgentRunShowcaseVideos()
      .then(payload => {
        if (!Array.isArray(payload?.videos)) {
          throw new Error('首页视频作品数据格式不正确');
        }
        if (active) setState({ loading: false, videos: payload.videos, error: '' });
      })
      .catch(error => {
        if (active) {
          setState({
            loading: false,
            videos: [],
            error: error?.message || '首页视频作品暂时无法读取',
          });
        }
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="video-showcase" aria-labelledby="video-showcase-title">
      <div className="video-showcase__heading">
        <div>
          <p className="video-showcase__eyebrow">
            <Film size={14} />
            AI 视频
          </p>
          <h2 id="video-showcase-title">从灵感到成片，每一步都看得见</h2>
          <p>看真实作品，也可以点开回看它是怎么制作出来的。</p>
        </div>
      </div>

      {state.loading ? (
        <div className="video-showcase__state" aria-busy="true">正在加载视频作品…</div>
      ) : state.error ? (
        <div className="video-showcase__state video-showcase__state--error" role="alert">
          <CircleAlert size={16} />
          <span>{state.error}</span>
        </div>
      ) : state.videos.length === 0 ? (
        <div className="video-showcase__state">
          暂无公开作品。生成真实视频后，可在任务回放页发布到首页。
        </div>
      ) : (
        <div className="video-showcase__grid">
          {state.videos.map(item => (
            <article className="video-showcase__card" key={item.runId}>
              <div className="video-showcase__preview">
                <video
                  src={item.video.url}
                  controls
                  preload="metadata"
                  playsInline
                  aria-label={item.title}
                />
              </div>
              <div className="video-showcase__card-copy">
                <div>
                  <h3>{item.title}</h3>
                  <p>{item.prompt}</p>
                </div>
                <Link
                  className="video-showcase__replay-link"
                  to={`/showcase/video/${encodeURIComponent(item.runId)}?replay=1#step=1`}
                >
                  <Play size={14} />
                  看制作过程
                  <ArrowUpRight size={14} />
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
