import sharp from 'sharp';
import { photoOf } from '@/server/answers';
import { picture } from '@/server/art/mockup';
import { db } from '@/server/db';
import { notFound, privateFile, withUser } from '@/server/http';
import { noteState } from '@/server/notes';
import { store } from '@/server/storage';

/**
 * A photo sent with feedback. Its sender can see it, and so can admins who may read feedback. The person it is about
 * sees it with the words, once those can be read; in a chain they see it only on their T-shirt.
 */
export async function GET(_: Request, { params }: { params: Promise<{ feedbackId: string }> }) {
  return withUser(async (user) => {
    const { feedbackId } = await params;
    const feedback = await db.feedback.findUnique({ where: { id: feedbackId }, include: { recipient: { select: { teamId: true } } } });
    const photoId = feedback && photoOf(feedback.answers);
    if (!feedback || !photoId) return notFound();
    const allowed = (user.role === 'ADMIN' && user.canReviewFeedback) || feedback.authorId === user.employeeId
      || (!feedback.turnId && feedback.current && feedback.recipientId === user.employeeId && !!feedback.recipient.teamId
        && !!(await noteState(feedback.recipientId, feedback.recipient.teamId))?.about?.some((l) => l.id === feedback.id));
    if (!allowed) return notFound();
    const asset = await db.asset.findUnique({ where: { id: photoId } });
    if (!asset) return notFound();
    const small = await picture({
      key: `cache/v3/feedback-photo/${asset.sha256}-720.webp`, mime: 'image/webp',
      draw: async () => sharp(await store().get(asset.key)).resize({ width: 720, height: 720, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer(),
    });
    return privateFile(small, 'image/webp');
  });
}
