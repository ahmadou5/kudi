import { FastifyReply, FastifyRequest } from 'fastify';
import { LedgerService } from '../../services/ledgerService';
import { RateService } from '../../services/rateService';
import { errorResponse } from '../../utils/response';

export class BillsController {
  constructor(
    _ledgerService?: LedgerService,
    _rateService?: RateService
  ) {}

  /**
   * Bill payments are scheduled for v2 — explicitly returns 501 Not Implemented
   * and NEVER debits user balances or fabricates receipts.
   */
  public payBill = async (_request: FastifyRequest, reply: FastifyReply) => {
    return reply.status(501).send(
      errorResponse(
        'BILL_PAYMENTS_UNAVAILABLE',
        'Bill payments are not yet available and are scheduled for v2.',
        501
      )
    );
  };
}
