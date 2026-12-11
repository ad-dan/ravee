import { actionJson, actionOptions } from '@/lib/solana-actions';

export function GET() {
  return actionJson({
    rules: [
      {
        pathPattern: '/asset/**',
        apiPath: '/api/actions/asset/**',
      },
      {
        pathPattern: '/baskets/**',
        apiPath: '/api/actions/basket/**',
      },
    ],
  });
}

export function OPTIONS() {
  return actionOptions();
}
