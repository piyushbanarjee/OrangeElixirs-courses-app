import React from 'react';
import { ArrowUpRight, Check, EyeOff, ShieldAlert, ShieldCheck, Trash2, X } from 'lucide-react';
import { Badge, json } from '../components/UiPrimitives';
import { dateLabel } from '../model.mjs';

export default function ModerationQueue({ items, request, run, pending, navigate, setDiscussion, setAction }) {
  const targetFor = report => ({
    postId: report.postId || report.targetId,
    ...(report.type === 'reply' && report.targetId ? { commentId: report.targetId } : {}),
    reportId: report.id,
  });

  return (
    <div className="panel list">
      {items.map(report => {
        const isClosed = report.status === 'resolved' || report.status === 'dismissed';
        return (
          <article className="report-row" key={report.id}>
            <div className="report-icon"><ShieldCheck size={20}/></div>
            <div>
              <div className="row-title">
                <h3>{report.reportedUsername || 'Community report'}</h3>
                <Badge value={report.status || 'open'}/>
              </div>
              {(report.reportedUserUid || report.reportedUserEmail) && (
                <small className="mono">
                  {[report.reportedUserUid && `UID: ${report.reportedUserUid}`, report.reportedUserEmail].filter(Boolean).join(' · ')}
                </small>
              )}
              <p>{report.reason}</p>
              <blockquote>{report.content || 'Open the discussion to review the content.'}</blockquote>
              <small>{report.type === 'post' ? 'Post' : 'Reply'} · {dateLabel(report.createdAt)}</small>
              <div className="row-actions">
                <button
                  className="secondary"
                  onClick={() => setDiscussion({
                    id: report.postId || report.targetId,
                    title: 'Reported discussion',
                    preview: report.content,
                    report,
                  })}
                >
                  Review discussion <ArrowUpRight size={14}/>
                </button>
                {(report.reportedUserUid || report.reportedUserEmail) && (
                  <button
                    className="text-button"
                    onClick={() => navigate('users', report.reportedUserUid || report.reportedUserEmail)}
                  >
                    View student <ArrowUpRight size={14}/>
                  </button>
                )}
                {!isClosed && (
                  <>
                    <button
                      className="secondary"
                      disabled={pending}
                      onClick={() => run(
                        () => request(`/reports/${report.id}/resolve`, json('POST', { status: 'dismissed', note: 'Dismissed by moderator.' })),
                        'Report dismissed.',
                      )}
                    >
                      <X size={14}/>Dismiss
                    </button>
                    <button
                      className="secondary"
                      disabled={pending}
                      onClick={() => run(
                        () => request('/content/hide', json('POST', { ...targetFor(report), reason: report.reason || 'Hidden from moderation queue.' })),
                        'Content hidden.',
                      )}
                    >
                      <EyeOff size={14}/>Hide
                    </button>
                    <button
                      className="secondary"
                      disabled={pending}
                      onClick={() => setAction({
                        kind: 'remove',
                        record: targetFor(report),
                        defaultReason: report.reason || 'Removed for guideline violation.',
                      })}
                    >
                      <Trash2 size={14}/>Delete
                    </button>
                    {report.reportedUserUid && (
                      <button
                        className="secondary"
                        disabled={pending}
                        onClick={() => setAction({
                          kind: 'moderate',
                          defaultAction: 'suspend',
                          defaultReason: report.reason || 'Community guideline violation',
                          record: {
                            id: report.reportedUserUid,
                            displayName: report.reportedUsername || 'Student',
                            email: report.reportedUserEmail,
                            reportId: report.id,
                          },
                        })}
                      >
                        <ShieldAlert size={14}/>Block / Warn
                      </button>
                    )}
                    <button className="text-button" onClick={() => setAction({ kind: 'resolve', record: report })}>
                      Resolve <Check size={15}/>
                    </button>
                  </>
                )}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
