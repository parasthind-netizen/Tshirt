import { log } from '@/server/activity';
import { db } from '@/server/db';
import { withAdmin } from '@/server/http';
import { printListCsv } from '@/server/print-list';

export async function GET() {
  return withAdmin(async (user) => {
    await log(db, { id: user.id, name: user.name }, { action: 'order.list_downloaded', summary: 'Downloaded the final print list' });
    return new Response(await printListCsv(), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="techsara-final-print-list.csv"', 'Cache-Control': 'private, no-store' } });
  });
}
