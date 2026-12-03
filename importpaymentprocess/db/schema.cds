namespace importpayment;

using { cuid, managed } from '@sap/cds/common';


entity PaymentRequests : cuid, managed {
    requestDisplayId : String(30);
    requestNumber    : String(10);          // 10-digit number, generated in service handler
    paymentFlow      : String(30);          // MaterialSettlement / MaterialAdvance / ServiceSettlement / ServiceAdvance
    requestDate      : Date;                // auto-created on request
    requestedBy      : String(100);         // from SAP login
    status           : String(30) default 'Draft';   // Draft / Submitted / In Approval / Approved / Rejected / Paid
    remarks          : String(500);

    // Advance flows
    location    : String(100);              // auto fetch from PO
    contactNo   : String(20);
    contactMail : String(100);              // from SAP login

    // Treasury
    houseBank : String(20);                 // selected by Treasury before F110 payment run

    // Totals (sum of document lines)
    totalAmount   : Decimal(15,2);
    totalCurrency : String(5);

    documents : Composition of many PaymentDocuments
        on documents.request = $self;

    attachments : Composition of many PaymentAttachments
        on attachments.request = $self;

    approvals : Composition of many PaymentApprovals
        on approvals.request = $self;
}

entity PaymentDocuments : cuid {

    documentDisplayId : String(30);

    request : Association to PaymentRequests;

    // FI / F-47 document (Settlement flows)
    fiDocument  : String(20);
    paymentType : String(20);               // Advance / Settlement
    purposeCode : String(20);

    // Purchase Order details
    poNumber    : String(10);               // 10-digit PO number
    lineItem    : String(10);
    poCategory  : String(30);               // Material / Service
    description : String(500);

    // Supplier details
    vendorCode   : String(20);
    supplierName : String(150);

    // Invoice details
    invoiceNumber   : String(30);
    invoiceDate     : Date;
    invoiceCurrency : String(5);
    amount          : Decimal(15,2);
    capexRevex      : String(20);

    // Payment details
    paymentDueDate : Date;
    paymentTerms   : String(100);

    // Material-specific
    lastMaterialDeliveryDate : Date;

    // Service-specific
    lastServiceCompletionDate : Date;
    nonPOCases                : String(100);
    declarationConfirmed      : Boolean default false;

    // TDS (Service flows)
    tds        : String(50);                // user decision: Agree / Disagree
    tdsRate    : Decimal(5,2);              // entered by TDS team
    tdsGross   : Decimal(15,2);
    tdsValue   : Decimal(15,2);             // entered by TDS team
    tdsNet     : Decimal(15,2);
    grossUp    : Boolean default false;     // true when user disagrees with TDS deduction

    // Credit note details
    creditNoteDetails  : String(500);
    creditNoteDocument : String(20);

    // Advance validations (down payment in PO / budget)
    downPaymentAmount : Decimal(15,2);
    downPaymentUsed   : Decimal(15,2);
    budgetIO          : String(20);         // internal order for budget check

    // Import shipment details (Material Settlement)
    countryOfOrigin    : String(100);
    modeOfTransport    : String(50);
    billOfEntryNumber  : String(50);        // numeric only
    billOfEntryDate    : Date;
    portOfDischarge    : String(100);
    portCode           : String(20);
    billOfLadingNumber : String(50);
    billOfLadingDate   : Date;
    shipmentDate       : Date;
}

entity PaymentAttachments : cuid {

    attachmentDisplayId : String(30);

    request : Association to PaymentRequests;

    fileName       : String(255);
    mediaType      : String(100);
    attachmentType : String(50);            // Commercial Invoice, PO Copy, BOE Copy, BL Copy, Credit Note, PI Copy,
                                            // Agreement, Third Party Bills, Transport Documents, GM/Head Approval Mail
    content        : LargeBinary;
}

entity PaymentApprovals : cuid {

    request : Association to PaymentRequests;

    level      : Integer;                   // order in the approval chain: 1, 2, 3
    role       : String(20);                // TDS / AP / Treasury
    approver   : String(100);
    action     : String(20) default 'Pending';   // Pending / Approved / Rejected
    remarks    : String(400);               // mandatory on action
    actionDate : Timestamp;
}

entity RoleAssignment : cuid {
    name   : String(100);
    mailId : String(100);
    role   : String(20);     // TDS / AP / Treasury
}