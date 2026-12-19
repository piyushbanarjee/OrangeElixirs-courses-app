import { createHash } from 'node:crypto';

export async function handleReplyCreated(db, event) {
  if (!event.data) return;
  const { postId, commentId } = event.params;
  const comment = event.data.data();
  const eventId = `reply_${createHash('sha256').update(`${postId}/${commentId}`).digest('hex')}`;
  await db.runTransaction(async tx => {
    const markerRef = db.doc(`processed_events/${eventId}`);
    const marker = await tx.get(markerRef);
    if (marker.exists) return;
    const postRef = db.doc(`forum_posts/${postId}`);
    const post = await tx.get(postRef);
    let parent;
    if (comment.parentId) parent = await tx.get(postRef.collection('comments').doc(comment.parentId));
    let recipientUid = parent?.data()?.authorUid || post.data()?.authorUid;
    const recipientEmail = parent?.data()?.authorEmail || post.data()?.authorEmail;
    if (!recipientUid && recipientEmail) {
      const users = await tx.get(db.collection('users').where('email', '==', recipientEmail.toLowerCase()).limit(1));
      recipientUid = users.docs[0]?.id;
    }
    const deleting = recipientUid && (await tx.get(db.doc('account_deletions/' + recipientUid))).exists;
    if (post.exists) tx.update(postRef, { comments: (post.data().comments || 0) + 1 });
    const selfReply = recipientUid === comment.authorUid || Boolean(recipientEmail && recipientEmail.toLowerCase() === comment.authorEmail?.toLowerCase());
    if (post.exists && !post.data().deleted && recipientUid && !selfReply && !deleting) {
      tx.set(db.doc(`users/${recipientUid}/notifications/${eventId}`), {
        type: 'reply', postId, commentId, read: false,
        message: `${comment.official ? 'Orange Elixirs' : comment.username || 'A student'} replied to your discussion.`, createdAt: new Date().toISOString(),
      });
    }
    tx.create(markerRef, { processedAt: new Date().toISOString() });
  });
}
