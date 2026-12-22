import React from 'react';
import { Badge } from '../components/UiPrimitives';
import { dateLabel } from '../model.mjs';

export function UsersPanel({ items }) {
  return (
    <div className="panel table-wrap">
      <table>
        <thead>
          <tr>
            <th>Student</th>
            <th>Account ID</th>
            <th>Last profile update</th>
          </tr>
        </thead>
        <tbody>
          {items.map(student => (
            <tr key={student.id}>
              <td>
                <div className="person">
                  <div className="avatar">{student.displayName?.[0] || 'S'}</div>
                  <div>
                    <strong>{student.displayName || 'Student'}</strong>
                    {student.email && <small>{student.email}</small>}
                  </div>
                </div>
              </td>
              <td><code>{student.id}</code></td>
              <td>{dateLabel(student.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function StaffPanel({ items, setAction }) {
  return (
    <div className="panel table-wrap">
      <table>
        <thead>
          <tr><th>Team member</th><th>Role</th><th>Status</th><th/></tr>
        </thead>
        <tbody>
          {items.map(member => (
            <tr key={member.id}>
              <td>
                <div className="person">
                  <div className="avatar official">{member.role === 'owner' ? 'O' : 'M'}</div>
                  <div>
                    <strong>{member.displayName || member.email}</strong>
                    <small>{member.email}</small>
                  </div>
                </div>
              </td>
              <td><Badge value={member.role}/></td>
              <td><Badge value={member.active === false ? 'revoked' : 'active'}/></td>
              <td>
                {member.role !== 'owner' && member.active !== false && (
                  <button className="danger-text" onClick={() => setAction({ kind: 'revoke', record: member })}>Remove access</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AuditLogPanel({ items }) {
  return (
    <div className="panel table-wrap">
      <table>
        <thead>
          <tr><th>Action</th><th>Performed by</th><th>Record</th><th>Date</th></tr>
        </thead>
        <tbody>
          {items.map(event => (
            <tr key={event.id}>
              <td><strong>{event.action}</strong></td>
              <td>{event.actorEmail}</td>
              <td className="mono">{event.target}</td>
              <td>{dateLabel(event.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
