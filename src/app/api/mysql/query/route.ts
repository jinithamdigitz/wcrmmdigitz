import { NextResponse } from 'next/server';
import {
  getCurrentAccount,
  requireMenuVisibility,
  toErrorResponse,
} from '@/lib/auth/mysql-account';
import { executeAccountScopedQuery, AccountScopedQueryError } from '@/lib/db/query-client';
import { findMenuRequirementsForQueryTable } from '@/lib/sidebar-navigation';

export async function POST(request: Request) {
  try {
    const ctx=await getCurrentAccount();
    const req=await request.json();
    if (
      typeof req === 'object' &&
      req !== null &&
      'table' in req &&
      typeof req.table === 'string'
    ) {
      const requiredMenus = findMenuRequirementsForQueryTable(req.table);
      if (requiredMenus) {
        await requireMenuVisibility(ctx, requiredMenus);
      }
    }
    const result=await executeAccountScopedQuery(req,ctx.accountId,ctx.userId);
    return NextResponse.json(result);
  } catch(error){
    if(error instanceof AccountScopedQueryError) return NextResponse.json({error:error.message},{status:403});
    return toErrorResponse(error);
  }
}
