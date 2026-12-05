import mysqlPool from '@/lib/db/mysql';
import { isMessageTemplate } from '@/lib/whatsapp/template-row-guard';
import type { MessageTemplate } from '@/types';
import type { ResolvedTemplate } from './template-body';

function baseLanguage(language: string): string {
  return language.toLowerCase().split(/[_-]/)[0];
}

export async function resolveTemplateRowMySql(
  accountId: string,
  templateName: string,
  requestedLanguage?: string | null
): Promise<ResolvedTemplate> {
  const [result] = await mysqlPool.execute(
    'SELECT * FROM message_templates WHERE account_id = ? AND name = ?',
    [accountId, templateName]
  );
  const rows = (result as MessageTemplate[])
    .slice()
    .sort((a, b) => (a.language ?? '').localeCompare(b.language ?? ''));
  const fallbackLanguage = requestedLanguage || 'en_US';
  let chosen: MessageTemplate | undefined;
  if (requestedLanguage) {
    const wanted = requestedLanguage.toLowerCase();
    chosen =
      rows.find((row) => row.language?.toLowerCase() === wanted) ??
      rows.find(
        (row) =>
          row.language &&
          baseLanguage(row.language) === baseLanguage(requestedLanguage)
      );
  } else {
    chosen =
      rows.find((row) => row.language === 'en_US') ??
      rows.find((row) => row.language === 'en') ??
      rows[0];
  }

  if (!chosen) {
    return { row: null, malformed: false, language: fallbackLanguage };
  }
  if (!isMessageTemplate(chosen)) {
    return { row: null, malformed: true, language: fallbackLanguage };
  }
  return {
    row: chosen,
    malformed: false,
    language: requestedLanguage || chosen.language || 'en_US',
  };
}
