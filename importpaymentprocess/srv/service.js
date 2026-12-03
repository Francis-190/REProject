const cds = require('@sap/cds');

module.exports = cds.service.impl(async function () {
  const { PaymentRequests } = this.entities;

  this.on('createRefNumber', async () => {
    const d = new Date();
    const ymd = d.toISOString().slice(0, 10).replace(/-/g, '');
    const { n } = await SELECT.one.from(PaymentRequests).columns('count(*) as n')
      .where({ requestNumber: { like: `IMP-${ymd}-%` } });
    return `IMP-${ymd}-${String((n || 0) + 1).padStart(4, '0')}`;
  });

  this.before('CREATE', PaymentRequests, req => {
    req.data.status = req.data.status || 'Submitted';
    req.data.createdBy ??= req.user.id;
  });
});