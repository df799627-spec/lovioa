import React, { useState, useEffect } from 'react';
import { Send, MessageCircle, CornerDownRight } from 'lucide-react';
import { useProjectStore } from '../../store/useProjectStore';
import type { Comment } from '../../types';
import ConfirmDialog from '../ConfirmDialog';

interface CommentPanelProps {
  shotId?: string;
  nodeId?: string;
  onClose?: () => void;
}

export function CommentPanel({ shotId, nodeId, onClose }: CommentPanelProps) {
  const { project, comments, loadComments, createComment, deleteComment } = useProjectStore();
  const [newComment, setNewComment] = useState('');
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyContent, setReplyContent] = useState('');
  const [loading, setLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (project) {
      loadComments({ shotId, nodeId });
    }
  }, [project, shotId, nodeId, loadComments]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim() || !project) return;

    setLoading(true);
    try {
      await createComment({
        shotId,
        nodeId,
        content: newComment.trim(),
      });
      setNewComment('');
    } finally {
      setLoading(false);
    }
  };

  const handleReply = async (parentId: string) => {
    if (!replyContent.trim() || !project) return;

    setLoading(true);
    try {
      await createComment({
        shotId,
        nodeId,
        content: replyContent.trim(),
        parentId,
      });
      setReplyContent('');
      setReplyTo(null);
    } finally {
      setLoading(false);
    }
  };

  const requestDelete = (commentId: string) => {
    setDeleteTarget(commentId);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    await deleteComment(deleteTarget);
    setDeleting(false);
    setDeleteTarget(null);
  };

  const filteredComments = comments.filter((c) => {
    if (shotId && c.shotId !== shotId) return false;
    if (nodeId && c.nodeId !== nodeId) return false;
    return true;
  });

  // Group comments by parent
  const rootComments = filteredComments.filter((c) => !c.parentId);
  const getReplies = (parentId: string) => filteredComments.filter((c) => c.parentId === parentId);

  const formatTime = (createdAt: string) => {
    const date = new Date(createdAt);
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);

    if (minutes < 1) return '刚刚';
    if (minutes < 60) return `${minutes}分钟前`;
    if (hours < 24) return `${hours}小时前`;
    if (days < 7) return `${days}天前`;
    return date.toLocaleDateString('zh-CN');
  };

  return (
    <div className="flex flex-col h-full bg-[var(--color-bg-primary)]">
      {/* Header */}
      <div className="flex items-center justify-between p-3 border-b border-[var(--color-border-default)]">
        <div className="flex items-center gap-2">
          <MessageCircle className="w-5 h-5 text-[var(--color-text-tertiary)]" />
          <h3 className="font-medium text-[var(--color-text-primary)]">评论</h3>
          <span className="text-xs text-[var(--color-text-tertiary)]">
            {filteredComments.length}
          </span>
        </div>
        {onClose && (
          <button onClick={onClose} className="text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]">
            ×
          </button>
        )}
      </div>

      {/* Comment List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {rootComments.length === 0 ? (
          <p className="text-center text-base text-[var(--color-text-tertiary)] py-8">
            暂无评论
          </p>
        ) : (
          rootComments.map((comment) => (
            <CommentItem
              key={comment.id}
              comment={comment}
              replies={getReplies(comment.id)}
              onDelete={requestDelete}
              onReply={(id) => setReplyTo(id)}
              replyTo={replyTo}
              replyContent={replyContent}
              setReplyContent={setReplyContent}
              onSendReply={handleReply}
              loading={loading}
              formatTime={formatTime}
            />
          ))
        )}
      </div>

      {/* New Comment Input */}
      <form onSubmit={handleSubmit} className="p-3 border-t border-[var(--color-border-default)]">
        <div className="flex gap-2">
          <input
            type="text"
            value={newComment}
            onChange={(e) => setNewComment(e.target.value)}
            placeholder="添加评论..."
            className="ui-form-field flex-1 text-base rounded-[var(--r-sm)] px-3 py-2 text-[var(--color-text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--color-info)]"
            disabled={loading}
          />
          <button
            type="submit"
            disabled={!newComment.trim() || loading}
            className="p-2 bg-[var(--color-info)] hover:bg-[var(--color-action-hover)] text-[var(--color-on-solid)] rounded-[var(--r-sm)] disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </form>
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="删除评论"
        message="确定删除这条评论吗？删除后无法恢复。"
        confirmLabel="删除"
        loading={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </div>
  );
}

interface CommentItemProps {
  comment: Comment;
  replies: Comment[];
  onDelete: (id: string) => void;
  onReply: (id: string) => void;
  replyTo: string | null;
  replyContent: string;
  setReplyContent: (v: string) => void;
  onSendReply: (parentId: string) => void;
  loading: boolean;
  formatTime: (t: string) => string;
}

function CommentItem({
  comment,
  replies,
  onDelete,
  onReply,
  replyTo,
  replyContent,
  setReplyContent,
  onSendReply,
  loading,
  formatTime,
}: CommentItemProps) {
  return (
    <div className="space-y-2">
      {/* Main Comment */}
      <div className="flex gap-2">
        <div className="w-8 h-8 rounded-[var(--r-full)] bg-[var(--color-bg-tertiary)] flex items-center justify-center flex-shrink-0">
          {comment.userAvatar ? (
            <img src={comment.userAvatar} alt="" className="w-8 h-8 rounded-[var(--r-full)] object-cover" />
          ) : (
            <span className="text-xs text-[var(--color-text-tertiary)]">
              {(comment.userName || '用户')[0]}
            </span>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-base font-medium text-[var(--color-text-primary)]">
              {comment.userName || '用户'}
            </span>
            <span className="text-xs text-[var(--color-text-tertiary)]">
              {formatTime(comment.createdAt)}
            </span>
          </div>
          <p className="text-base text-[var(--color-text-secondary)] break-words">
            {comment.content}
          </p>
          <div className="flex items-center gap-2 mt-1">
            <button
              onClick={() => onReply(comment.id)}
              className="text-xs text-[var(--color-accent)] hover:underline"
            >
              回复
            </button>
            <button
              onClick={() => onDelete(comment.id)}
              className="text-xs text-[var(--color-text-tertiary)] hover:text-[var(--color-danger)]"
            >
              删除
            </button>
          </div>
        </div>
      </div>

      {/* Replies */}
      {replies.length > 0 && (
        <div className="ml-10 space-y-2 border-l-2 border-[var(--color-border-default)] pl-3">
          {replies.map((reply) => (
            <div key={reply.id} className="flex gap-2">
              <CornerDownRight className="w-4 h-4 text-[var(--color-text-tertiary)] mt-1 flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-base font-medium text-[var(--color-text-primary)]">
                    {reply.userName || '用户'}
                  </span>
                  <span className="text-xs text-[var(--color-text-tertiary)]">
                    {formatTime(reply.createdAt)}
                  </span>
                </div>
                <p className="text-base text-[var(--color-text-secondary)] break-words">
                  {reply.content}
                </p>
                <button
                  onClick={() => onDelete(reply.id)}
                  className="text-xs text-[var(--color-text-tertiary)] hover:text-[var(--color-danger)] mt-1"
                >
                  删除
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Reply Input */}
      {replyTo === comment.id && (
        <div className="ml-10 flex gap-2 mt-2">
          <input
            type="text"
            value={replyContent}
            onChange={(e) => setReplyContent(e.target.value)}
            placeholder="回复..."
            className="ui-form-field flex-1 text-base rounded-[var(--r-sm)] px-2 py-1 text-[var(--color-text-primary)]"
            disabled={loading}
          />
          <button
            onClick={() => onSendReply(comment.id)}
            disabled={!replyContent.trim() || loading}
              className="text-base px-3 py-1 bg-[var(--color-info)] text-[var(--color-on-solid)] rounded-[var(--r-sm)] disabled:opacity-50"
          >
            发送
          </button>
          <button
            onClick={() => onReply('')}
            className="text-base px-3 py-1 text-[var(--color-text-tertiary)] hover:text-[var(--color-text-secondary)]"
          >
            取消
          </button>
        </div>
      )}
    </div>
  );
}

export default CommentPanel;
