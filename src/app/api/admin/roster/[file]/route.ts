import { log } from '@/server/activity';
import { db } from '@/server/db';
import { notFound, withAdmin } from '@/server/http';
import { exportRoster, templateCsv, templateXlsx } from '@/server/roster';

const download = (body: BodyInit, type: string, name: string) =>
  new Response(body, { headers: { 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'private, no-store' } });

export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  return withAdmin(async (user) => {
    switch ((await params).file) {
      case 'template.csv':
        return download(templateCsv(), 'text/csv; charset=utf-8', 'techsara-roster-template.csv');
      case 'template.xlsx':
        return download(new Uint8Array(templateXlsx()), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'techsara-roster-template.xlsx');
      case 'employees.csv':
        await log(db, { id: user.id, name: user.name }, { action: 'roster.exported', summary: 'Downloaded the employee roster' });
        return download(await exportRoster(), 'text/csv; charset=utf-8', 'techsara-employees.csv');
      default:
        return notFound();
    }
  });
}
