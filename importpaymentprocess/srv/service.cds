using { importpayment as db } from '../db/schema';

namespace payment.srv;

@path: '/payment'
service PaymentService {

  entity PaymentRequests    as projection on db.PaymentRequests;

  entity PaymentDocuments   as projection on db.PaymentDocuments;

  entity PaymentAttachments as projection on db.PaymentAttachments;
  entity PaymentApprovals as projection on db.PaymentApprovals;

  entity RoleAssignment     as projection on db.RoleAssignment;

  function createRefNumber() returns String;

}
