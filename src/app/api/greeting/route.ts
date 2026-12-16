import { mediaBytes, notFound, withUser } from '@/server/http';
import { greetingFor, joinLines } from '@/server/voice';

/** The doll's greeting for the person who asks. */
export async function GET(request: Request) {
  return withUser(async (user) => {
    const greeting = await greetingFor(user.name);
    return greeting ? mediaBytes(request, await joinLines(greeting.lines), 'audio/wav') : notFound();
  });
}
