sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/ui/core/SeparatorItem",
    "sap/m/MessageToast",
    "sap/m/MessageBox"
], function (Controller, JSONModel, Filter, FilterOperator, SeparatorItem, MessageToast, MessageBox) {
    "use strict";

    // text fields the user can edit -> never null, so Inputs bind cleanly
    var TEXT_FIELDS = [
        "purposeCode", "paymentTerms", "creditNoteDetails", "creditNoteDocument",
        "countryOfOrigin", "modeOfTransport", "portOfDischarge", "portCode",
        "billOfEntryNumber", "billOfLadingNumber", "nonPOCases", "contactNo",
        "budgetIO", "location", "contactMail"
    ];

    // only fields that exist on payment.srv.PaymentService.PaymentDocuments
    var DOC_FIELDS = [
        "fiDocument", "paymentType", "purposeCode", "poNumber", "lineItem", "poCategory",
        "description", "vendorCode", "supplierName", "invoiceNumber", "invoiceDate",
        "invoiceCurrency", "amount", "capexRevex", "paymentDueDate", "paymentTerms",
        "lastMaterialDeliveryDate", "lastServiceCompletionDate", "nonPOCases",
        "declarationConfirmed", "tdsRate", "tdsGross", "tdsValue", "tdsNet", "grossUp",
        "creditNoteDetails", "creditNoteDocument", "downPaymentAmount", "downPaymentUsed",
        "budgetIO", "countryOfOrigin", "modeOfTransport", "billOfEntryNumber",
        "billOfEntryDate", "portOfDischarge", "portCode", "billOfLadingNumber",
        "billOfLadingDate", "shipmentDate"
    ];

    // Edm.Decimal fields are sent as strings; everything else keeps its JS type
    var DECIMAL_FIELDS = [
        "amount", "tdsRate", "tdsGross", "tdsValue", "tdsNet",
        "downPaymentAmount", "downPaymentUsed"
    ];

    var SUBMIT_GROUP = "submitGroup";

    // attachment limits
    var MAX_FILE_SIZE = 5 * 1024 * 1024;   // 5 MB
    var ALLOWED_EXT = ["pdf", "png", "jpg", "jpeg", "doc", "docx", "xls", "xlsx", "msg", "eml"];

    // attachment slots shown as columns; the value is stored as PaymentAttachments.attachmentType
    var ATT_TYPES = {
        commercialInvoice: "Commercial Invoice",
        poCopy: "PO Copy",
        boeCopy: "BOE Copy",
        bolCopy: "Bill of Lading Copy",
        creditNote: "Credit Note",
        headApproval: "Head Approval Mail"
    };

    // validation label -> column group to switch on ("none" = always visible column)
    var FIELD_GROUP = {
        "Invoice Number": "none",
        "Invoice Date": "none",
        "Purpose Code": "payment",
        "Payment Terms": "payment",
        "Payment Due Date": "payment",
        "Bill of Entry Number": "shipment",
        "Last Date of Material Delivery": "shipment",
        "Last Date of Service Completion": "service",
        "TDS Deduction": "service",
        "Contact Number": "advance",
        "Declaration": "declaration"
    };

    var COLUMN_GROUPS = ["payment", "shipment", "transport", "service", "advance", "declaration", "attachments"];

    return Controller.extend(
        "importpaymentui.controller.MaterialService",
        {

            // =========================================
            // INITIALIZATION
            // =========================================
            onInit: function () {

                this._aDocuments = [];         // one object per FI row
                this._mFiles = {};             // "docID|attachmentType" -> File
                this._mAdvanceDocs = {};
                this._mSettlementDocs = {};

                this.getView().setModel(
                    new JSONModel({
                        requestNumber: "",
                        requestDisplayId: "",
                        paymentFlow: "",
                        requestedBy: "Current User",
                        requestDate: this._today(),
                        status: "New",
                        statusState: "Information",
                        paymentType: "Settlement",
                        remarks: ""
                    }),
                    "request"
                );

                this.getView().setModel(
                    new JSONModel({ items: [], materialItems: [], serviceItems: [] }),
                    "docs"
                );
                this.getView().setModel(new JSONModel({ items: [] }), "advanceDocs");
                this.getView().setModel(new JSONModel({ items: [] }), "settlementDocs");

                // one column group at a time; "payment" is the starting section
                var oCols = {};
                COLUMN_GROUPS.forEach(function (sKey) { oCols[sKey] = (sKey === "payment"); });

                this.getView().setModel(
                    new JSONModel({
                        isAdvanceMode: false,
                        docCount: "0",
                        materialCount: "0",
                        serviceCount: "0",
                        showMaterial: true,
                        showService: false,
                        totalText: "0.00",
                        busy: false,
                        cols: oCols,
                        errorCount: 0,
                        errorText: ""
                    }),
                    "view"
                );

                this.getView().setModel(
                    new JSONModel({
                        items: [
                            { key: "P001", text: "P001 - Import Payment" },
                            { key: "P002", text: "P002 - Advance Payment" },
                            { key: "P003", text: "P003 - Other Purpose" }
                        ]
                    }),
                    "purposeCodes"
                );

                this.getView().setModel(
                    new JSONModel({
                        items: [
                            { key: "Agree", text: "Agree" },
                            { key: "Disagree", text: "Disagree" }
                        ]
                    }),
                    "tdsDecisionOptions"
                );

                // bind the two fragment tables (Material / Service)
                [
                    { id: "materialTbl", path: "/materialItems", title: "Material documents", ship: true, svc: false },
                    { id: "serviceTbl", path: "/serviceItems", title: "Service documents", ship: false, svc: true }
                ].forEach(function (c) {
                    var oTable = this.byId(c.id + "--documentTable");
                    if (!oTable) {
                        return;
                    }
                    oTable.bindRows("docs>" + c.path);
                    oTable.setModel(new JSONModel({
                        title: c.title, count: 0, showShip: c.ship, showSvc: c.svc
                    }), "tbl");
                }.bind(this));

                this._generateRequestIds();
                this._loadSettlementList();
            },


            // =========================================
            // HELPERS
            // =========================================

            // local date as yyyy-MM-dd (toISOString would give the UTC date)
            _today: function () {
                var d = new Date();
                var pad = function (n) { return String(n).padStart(2, "0"); };
                return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
            },

            // Placeholder Request Number / Display ID shown until the backend assigns the real
            // reference number on submit (createRefNumber).
            _generateRequestIds: function () {

                var oRequest = this.getView().getModel("request");
                var oNow = new Date();

                var pad = function (n, iLen) {
                    return String(n).padStart(iLen || 2, "0");
                };

                var sDate = oNow.getFullYear() + pad(oNow.getMonth() + 1) + pad(oNow.getDate());
                var sTime = pad(oNow.getHours()) + pad(oNow.getMinutes()) + pad(oNow.getSeconds());
                var sRand = pad(Math.floor(Math.random() * 1000), 3);

                oRequest.setProperty("/requestNumber", "IMP-" + sDate + "-" + sTime + sRand);
                oRequest.setProperty("/requestDisplayId", "PR-" + pad(Date.now() % 1000000, 6));
                oRequest.setProperty("/requestDate", this._today());
            },

            _docRef: function (oDoc) {
                return oDoc.fiDocument || oDoc.poNumber || oDoc.ID;
            },

            // tolerant matching: "Material", "MATERIAL", "Goods", "Services" ...
            // anything that is not a service is handled as Material
            _getCategory: function (sCat) {
                var s = String(sCat || "").toLowerCase();
                return s.indexOf("serv") > -1 ? "Service" : "Material";
            },

            // group header for the dropdowns: "Material documents" / "Service documents"
            getCategoryGroupHeader: function (oGroup) {
                return new SeparatorItem({ text: oGroup.key + " documents" });
            },

            // Prepares one row from a backend PaymentDocuments record.
            _prepareDoc: function (oRaw) {

                var oDoc = {};

                // copy plain backend values, drop OData annotations such as @odata.etag
                Object.keys(oRaw).forEach(function (sKey) {
                    if (sKey.charAt(0) !== "@") {
                        oDoc[sKey] = oRaw[sKey];
                    }
                });

                TEXT_FIELDS.forEach(function (sKey) {
                    if (oDoc[sKey] === undefined || oDoc[sKey] === null) {
                        oDoc[sKey] = "";
                    }
                });

                // fields that exist only after the backend entity is extended
                oDoc.tdsDecision = oDoc.tdsDecision || oDoc.tds || "";
                oDoc.grossUp = !!oDoc.grossUp;
                oDoc.declarationConfirmed = false;

                oDoc.category = this._getCategory(oDoc.poCategory);
                var bService = oDoc.category === "Service";
                var bMaterial = !bService;

                var sType = String(
                    oDoc.paymentType ||
                    this.getView().getModel("request").getProperty("/paymentType") || ""
                ).toLowerCase();
                var bAdvance = sType === "advance";
                var bSettlement = sType === "settlement";

                oDoc.canSettle = bSettlement;
                oDoc.canAdvance = bAdvance;
                oDoc.canShip = bMaterial && bSettlement;
                oDoc.canService = bService;

                // TDS Gross = amount the TDS is calculated on (override if the backend sends it)
                if (bService && (oDoc.tdsGross === undefined || oDoc.tdsGross === null)) {
                    oDoc.tdsGross = oDoc.amount;
                }

                // invoice number / date are editable only when the backend has no value
                oDoc.invoiceNumberEditable = !oDoc.invoiceNumber;
                oDoc.invoiceDateEditable = !oDoc.invoiceDate;
                oDoc.canServiceSettle = bService && bSettlement;
                oDoc.needsDeclaration = bAdvance || (bService && bSettlement);

                // attachment slots for this FI (one file per document type)
                oDoc.att = this._buildAttachments(oDoc);

                return oDoc;
            },

            // already loaded FIs keep what the user typed
            _pickDocs: function (aKeys, mCache) {

                return aKeys.map(function (sKey) {

                    var oExisting = this._aDocuments.filter(function (d) {
                        return d.ID === sKey;
                    })[0];

                    if (oExisting) {
                        return oExisting;
                    }

                    return mCache[sKey] ? this._prepareDoc(mCache[sKey]) : null;

                }.bind(this)).filter(Boolean);
            },

            // true when the selected keys mix Material and Service documents
            _isMixedSelection: function (aKeys, mCache) {

                var aCats = aKeys.map(function (k) {
                    var o = mCache[k];
                    return this._getCategory(o && o.poCategory);
                }.bind(this));

                return aCats.some(function (c) { return c !== aCats[0]; });
            },

            // =========================================
            // ATTACHMENT SLOTS PER FI (one column each)
            // Commercial Invoice, PO Copy: every FI
            // BOE Copy, Bill of Lading Copy: material settlement
            // Credit Note: settlement, optional
            // Head Approval Mail: service with TDS = Disagree
            // =========================================
            _slot: function (bApplicable, bRequired) {
                return {
                    applicable: !!bApplicable,
                    required: !!bRequired,
                    fileName: ""
                };
            },

            _buildAttachments: function (oDoc) {
                var bHead = !!(oDoc.canService && oDoc.tdsDecision === "Disagree");

                return {
                    commercialInvoice: this._slot(true, true),
                    poCopy: this._slot(true, true),
                    boeCopy: this._slot(oDoc.canShip, true),
                    bolCopy: this._slot(oDoc.canShip, true),
                    creditNote: this._slot(oDoc.canSettle, false),
                    headApproval: this._slot(bHead, true)
                };
            },

            // TDS gross-up -> Head Approval Mail column becomes active / required
            _syncHeadApproval: function (oModel, sPath, oDoc, bNeeded) {

                oModel.setProperty(sPath + "/att/headApproval/applicable", bNeeded);

                if (!bNeeded) {
                    delete this._mFiles[oDoc.ID + "|headApproval"];
                    oModel.setProperty(sPath + "/att/headApproval/fileName", "");
                }
            },


            // read all rows of /PaymentDocuments for one payment type
            _readDocuments: async function (sPaymentType, iTop) {

                var oModel = this.getOwnerComponent().getModel();   // default OData V4 model

                var oBinding = oModel.bindList(
                    "/PaymentDocuments", null, null,
                    new Filter("paymentType", FilterOperator.EQ, sPaymentType)
                );

                var aContexts = await oBinding.requestContexts(0, iTop);
                var mDocs = {};

                var aItems = aContexts.map(function (c) {
                    var oDoc = Object.assign({}, c.getObject());
                    mDocs[oDoc.ID] = oDoc;

                    return {
                        key: oDoc.ID,
                        category: this._getCategory(oDoc.poCategory),
                        text: this._docRef(oDoc) + " - " + (oDoc.supplierName || "") +
                            " (" + oDoc.amount + " " + oDoc.invoiceCurrency + ")"
                    };
                }.bind(this));

                return { map: mDocs, items: aItems };
            },


            // =========================================
            // PAYMENT TYPE (ADVANCE / SETTLEMENT)
            // =========================================
            onPaymentTypeChange: function (oEvent) {

                var sNewType = oEvent.getSource().getSelectedKey();
                var oRequest = this.getView().getModel("request");
                var sOldType = sNewType === "Advance" ? "Settlement" : "Advance";

                if (!this._aDocuments.length) {
                    this._switchPaymentType(sNewType);
                    return;
                }

                MessageBox.confirm(
                    "Switching payment type will clear the current request. Continue?",
                    {
                        onClose: function (sAction) {
                            if (sAction === MessageBox.Action.OK) {
                                this._switchPaymentType(sNewType);
                            } else {
                                oRequest.setProperty("/paymentType", sOldType);
                            }
                        }.bind(this)
                    }
                );
            },

            _switchPaymentType: function (sType) {

                this.getView().getModel("request").setProperty("/paymentType", sType);
                this._generateRequestIds();
                this.getView().getModel("view").setProperty("/isAdvanceMode", sType === "Advance");

                this.byId("advanceDocSelect").setSelectedKeys([]);
                this.byId("settlementDocSelect").setSelectedKeys([]);

                this._aDocuments = [];
                this._mFiles = {};
                this._refreshDocuments();

                // the active section may not exist in the other payment type
                this._activateGroup("payment");
                var oSection = this.byId("columnGroupSelect");
                if (oSection && oSection.setSelectedKey) {
                    oSection.setSelectedKey("payment");
                }

                if (sType === "Advance") {
                    this._loadAdvanceList();
                } else {
                    this._loadSettlementList();
                }
            },


            // =========================================
            // LOAD DROPDOWNS
            // =========================================
            _loadAdvanceList: async function () {

                var oViewModel = this.getView().getModel("view");
                oViewModel.setProperty("/busy", true);

                try {
                    var oResult = await this._readDocuments("Advance", 200);

                    this._mAdvanceDocs = oResult.map;
                    this.getView().getModel("advanceDocs").setProperty("/items", oResult.items);

                    if (!oResult.items.length) {
                        MessageToast.show("No advance documents found.");
                    }
                } catch (oError) {
                    MessageBox.error("Could not load advance documents: " + oError.message);
                } finally {
                    oViewModel.setProperty("/busy", false);
                }
            },

            _loadSettlementList: async function () {

                var oViewModel = this.getView().getModel("view");
                oViewModel.setProperty("/busy", true);

                try {
                    var oResult = await this._readDocuments("Settlement", 500);

                    this._mSettlementDocs = oResult.map;
                    this.getView().getModel("settlementDocs").setProperty("/items", oResult.items);

                    if (!oResult.items.length) {
                        MessageToast.show("No settlement documents found.");
                    }
                } catch (oError) {
                    MessageBox.error("Could not load settlement documents: " + oError.message);
                } finally {
                    oViewModel.setProperty("/busy", false);
                }
            },


            // =========================================
            // ADVANCE: USER PICKS FROM DROPDOWN
            // =========================================
            onAdvanceSelectionFinish: function (oEvent) {

                var aKeys = oEvent.getParameter("selectedItems").map(function (oItem) {
                    return oItem.getKey();
                });

                if (this._isMixedSelection(aKeys, this._mAdvanceDocs)) {
                    MessageBox.warning("Select either Material or Service documents in one request, not both.");
                    oEvent.getSource().setSelectedKeys([]);
                    this._aDocuments = [];
                    this._refreshDocuments();
                    return;
                }

                this._aDocuments = this._pickDocs(aKeys, this._mAdvanceDocs);
                this._refreshDocuments();
            },


            // =========================================
            // SETTLEMENT: FETCH SELECTED FI / F-47 DOCUMENTS
            // =========================================
            onFetchDocument: function () {

                var aKeys = this.byId("settlementDocSelect").getSelectedKeys();

                if (!aKeys.length) {
                    MessageBox.warning("Select at least one FI / F-47 document.");
                    return;
                }

                if (this._isMixedSelection(aKeys, this._mSettlementDocs)) {
                    MessageBox.warning("Select either Material or Service documents in one request, not both.");
                    return;
                }

                this._aDocuments = this._pickDocs(aKeys, this._mSettlementDocs);
                this._refreshDocuments();

                MessageToast.show(this._aDocuments.length + " document(s) loaded.");
            },


            // =========================================
            // REFRESH EVERYTHING THAT DEPENDS ON THE DOCUMENT LIST
            // =========================================
            _refreshDocuments: function () {

                var oViewModel = this.getView().getModel("view");
                var oRequest = this.getView().getModel("request");
                var oDocs = this.getView().getModel("docs");

                var aMat = this._aDocuments.filter(function (d) { return d.category !== "Service"; });
                var aSvc = this._aDocuments.filter(function (d) { return d.category === "Service"; });

                oDocs.setProperty("/items", this._aDocuments);
                oDocs.setProperty("/materialItems", aMat);
                oDocs.setProperty("/serviceItems", aSvc);

                oViewModel.setProperty("/materialCount", String(aMat.length));
                oViewModel.setProperty("/serviceCount", String(aSvc.length));
                oViewModel.setProperty("/showMaterial", aMat.length > 0 || aSvc.length === 0);  // empty state shows once
                oViewModel.setProperty("/showService", aSvc.length > 0);

                var oMatTbl = this.byId("materialTbl--documentTable");
                var oSvcTbl = this.byId("serviceTbl--documentTable");
                if (oMatTbl && oMatTbl.getModel("tbl")) {
                    oMatTbl.getModel("tbl").setProperty("/count", aMat.length);
                }
                if (oSvcTbl && oSvcTbl.getModel("tbl")) {
                    oSvcTbl.getModel("tbl").setProperty("/count", aSvc.length);
                }

                var mTotals = {};
                this._aDocuments.forEach(function (d) {
                    var sCur = d.invoiceCurrency || "";
                    mTotals[sCur] = (mTotals[sCur] || 0) + Number(d.amount || 0);
                });

                var sTotal = Object.keys(mTotals).map(function (sCur) {
                    return mTotals[sCur].toFixed(2) + " " + sCur;
                }).join("  ·  ");

                oViewModel.setProperty("/totalText", sTotal || "0.00");
                oViewModel.setProperty("/docCount", String(this._aDocuments.length));

                oRequest.setProperty("/status", this._aDocuments.length ? "Draft" : "New");
                oRequest.setProperty("/statusState", "Information");

                // same value that is sent on submit ("" when nothing is selected or categories are mixed)
                oRequest.setProperty("/paymentFlow", this._aDocuments.length ? this._getPaymentFlow() : "");

                this._clearValidation();
            },

            // =========================================
            // COLUMN GROUPS (dropdown above the tables)
            // =========================================
            onColumnGroupChange: function (oEvent) {

                var sActive = oEvent.getSource().getSelectedKey();   // "overview" = base columns only
                this._activateGroup(sActive);
            },

            // shows exactly one column group
            _activateGroup: function (sActive) {

                var oViewModel = this.getView().getModel("view");

                COLUMN_GROUPS.forEach(function (sKey) {
                    oViewModel.setProperty("/cols/" + sKey, sKey === sActive);
                });
            },

            // used by validation: jump to the first section that has missing data
            _showGroups: function (aKeys) {

                if (!aKeys.length) {
                    return;
                }

                // keep the same left-to-right order as the switcher
                var sFirst = COLUMN_GROUPS.filter(function (sKey) {
                    return aKeys.indexOf(sKey) > -1;
                })[0];

                if (!sFirst) {
                    return;
                }

                this._activateGroup(sFirst);

                var oSelect = this.byId("columnGroupSelect");   // not present in the card layout
                if (oSelect && oSelect.setSelectedKey) {
                    oSelect.setSelectedKey(sFirst);
                }
            },


            onRemoveItem: function (oEvent) {

                var oContext = oEvent.getSource().getBindingContext("docs");

                if (!oContext) {
                    return;
                }

                var oDocument = oContext.getObject();

                this._aDocuments = this._aDocuments.filter(function (oItem) {
                    return oItem.ID !== oDocument.ID;
                });
                Object.keys(this._mFiles).forEach(function (k) {
                    if (k.indexOf(oDocument.ID + "|") === 0) { delete this._mFiles[k]; }
                }.bind(this));

                ["advanceDocSelect", "settlementDocSelect"].forEach(function (sId) {
                    var oCombo = this.byId(sId);
                    oCombo.setSelectedKeys(
                        oCombo.getSelectedKeys().filter(function (k) {
                            return k !== oDocument.ID;
                        })
                    );
                }.bind(this));

                this._refreshDocuments();

                MessageToast.show("Document removed.");
            },


            // =========================================
            // TDS (per FI row)
            // Agree    -> TDS is deducted from the vendor: net = amount - TDS
            // Disagree -> gross-up, we bear the TDS:      net = amount, grossUp = true
            // tdsRate must come from the backend.
            // Adjust the formula here if your business rule differs.
            // =========================================
            onTdsChange: function (oEvent) {

                var oContext = oEvent.getSource().getBindingContext("docs");

                if (!oContext) {
                    return;
                }

                var oModel = oContext.getModel();
                var sPath = oContext.getPath();
                var oDoc = oContext.getObject();

                var sDecision = oEvent.getParameter("selectedItem")
                    ? oEvent.getParameter("selectedItem").getKey()
                    : oDoc.tdsDecision;

                var fAmount = Number(oDoc.amount || 0);
                var fRate = Number(oDoc.tdsRate || 0);
                var fTds = fAmount * fRate / 100;

                oModel.setProperty(sPath + "/grossUp", sDecision === "Disagree");
                oModel.setProperty(sPath + "/tdsValue", sDecision ? fTds.toFixed(2) : "");
                oModel.setProperty(
                    sPath + "/tdsNet",
                    !sDecision ? "" : (sDecision === "Disagree" ? fAmount : fAmount - fTds).toFixed(2)
                );

                this._syncHeadApproval(oModel, sPath, oDoc, sDecision === "Disagree");
            },


            // =========================================
            // ATTACHMENTS (ONE FILE PER SLOT, PER FI ROW)
            // =========================================
            onFileChange: function (oEvent) {

                var oUploader = oEvent.getSource();
                var aFiles = oEvent.getParameter("files");

                if (!aFiles || !aFiles.length) {
                    var oDomRef = oUploader.getFocusDomRef();
                    if (oDomRef && oDomRef.files) {
                        aFiles = oDomRef.files;
                    }
                }

                var oContext = oUploader.getBindingContext("docs");
                var sSlot = oUploader.data("slot");

                if (!aFiles || !aFiles.length || !oContext || !sSlot) {
                    return;
                }

                var oFile = aFiles[0];
                var oDoc = oContext.getObject();

                // file type and size check
                var sExt = (oFile.name.split(".").pop() || "").toLowerCase();

                if (ALLOWED_EXT.indexOf(sExt) === -1) {
                    MessageBox.error("File type ." + sExt + " is not allowed. Allowed: " + ALLOWED_EXT.join(", ") + ".");
                    oUploader.clear();
                    return;
                }

                if (oFile.size > MAX_FILE_SIZE) {
                    MessageBox.error("\"" + oFile.name + "\" is larger than " + (MAX_FILE_SIZE / 1024 / 1024) + " MB.");
                    oUploader.clear();
                    return;
                }

                this._mFiles[oDoc.ID + "|" + sSlot] = oFile;
                oContext.getModel().setProperty(oContext.getPath() + "/att/" + sSlot + "/fileName", oFile.name);

                oUploader.clear();

                MessageToast.show(oFile.name + " attached as " + ATT_TYPES[sSlot] + ".");
            },

            onDeleteAttachment: function (oEvent) {

                var oButton = oEvent.getSource();
                var oContext = oButton.getBindingContext("docs");
                var sSlot = oButton.data("slot");

                if (!oContext || !sSlot) {
                    return;
                }

                delete this._mFiles[oContext.getObject().ID + "|" + sSlot];
                oContext.getModel().setProperty(oContext.getPath() + "/att/" + sSlot + "/fileName", "");

                MessageToast.show("Attachment removed.");
            },


            // =========================================
            // VALIDATION (EVERY FI IS CHECKED ON ITS OWN)
            // =========================================
            _validateRequest: function () {

                this._clearValidation();

                var oViewModel = this.getView().getModel("view");
                var aErrors = [];
                var mGroups = {};

                if (!this._aDocuments.length) {
                    aErrors.push(
                        this.getView().getModel("request").getProperty("/paymentType") === "Advance"
                            ? "Select at least one advance document."
                            : "Select and fetch at least one FI document."
                    );
                }

                this._aDocuments.forEach(function (d) {

                    var aMissing = [];

                    if (!d.invoiceNumber) { aMissing.push("Invoice Number"); }
                    if (!d.invoiceDate) { aMissing.push("Invoice Date"); }

                    if (!d.purposeCode) { aMissing.push("Purpose Code"); }
                    if (!d.paymentTerms) { aMissing.push("Payment Terms"); }

                    if (d.canSettle && !d.paymentDueDate) {
                        aMissing.push("Payment Due Date");
                    }

                    if (d.canShip) {
                        if (!d.billOfEntryNumber) { aMissing.push("Bill of Entry Number"); }
                        if (!d.lastMaterialDeliveryDate) { aMissing.push("Last Date of Material Delivery"); }
                    }

                    if (d.canServiceSettle && !d.lastServiceCompletionDate) {
                        aMissing.push("Last Date of Service Completion");
                    }

                    if (d.canService && !d.tdsDecision) { aMissing.push("TDS Deduction"); }
                    if (d.canAdvance && !d.contactNo) { aMissing.push("Contact Number"); }
                    if (d.needsDeclaration && !d.declarationConfirmed) { aMissing.push("Declaration"); }

                    Object.keys(d.att || {}).forEach(function (sKey) {
                        var a = d.att[sKey];
                        if (a.applicable && a.required && !this._mFiles[d.ID + "|" + sKey]) {
                            aMissing.push(ATT_TYPES[sKey]);
                        }
                    }.bind(this));

                    if (aMissing.length) {
                        aErrors.push("FI " + this._docRef(d) + ": " + aMissing.join(", ") + " required.");

                        aMissing.forEach(function (sLabel) {
                            var sGroup = FIELD_GROUP[sLabel] || "attachments";
                            if (sGroup !== "none") {
                                mGroups[sGroup] = true;
                            }
                        });
                    }

                }.bind(this));

                this._showGroups(Object.keys(mGroups));

                oViewModel.setProperty("/errorCount", aErrors.length);
                oViewModel.setProperty("/errorText", aErrors.join(" "));

                return aErrors.length === 0;
            },

            _clearValidation: function () {

                var oViewModel = this.getView().getModel("view");

                oViewModel.setProperty("/errorCount", 0);
                oViewModel.setProperty("/errorText", "");
            },


            // =========================================
            // SAVE DRAFT
            // =========================================
            onSaveDraft: function () {

                if (!this._aDocuments.length) {
                    MessageBox.warning("Add at least one document before saving.");
                    return;
                }

                // Backend save integration to be added.
                MessageBox.success(
                    "Draft data validated. CAP save integration is pending."
                );
            },


            // =========================================
            // SUBMIT REQUEST
            // =========================================
            onSubmitRequest: function () {

                if (!this._validateRequest()) {
                    MessageBox.error("Please fix the validation issues before submitting.");
                    return;
                }

                if (!this._getPaymentFlow()) {
                    MessageBox.error("All documents in one request must be the same category (Material or Service).");
                    return;
                }

                MessageBox.confirm("Are you sure you want to submit this request?", {
                    title: "Confirm Submission",
                    onClose: function (sAction) {
                        if (sAction === MessageBox.Action.OK) {
                            this._submitRequest();
                        }
                    }.bind(this)
                });
            },

            // "MaterialSettlement" | "MaterialAdvance" | "ServiceSettlement" | "ServiceAdvance"
            // (the same values Approver.controller.js expects). Returns "" if categories are mixed.
            _getPaymentFlow: function () {
                var aCats = this._aDocuments.map(function (d) { return d.canService ? "Service" : "Material"; });
                var bSame = aCats.every(function (c) { return c === aCats[0]; });
                if (!bSame) { return ""; }
                return aCats[0] + this.getView().getModel("request").getProperty("/paymentType");
            },

            // calls the unbound function import createRefNumber()
            _fetchRefNumber: async function () {
                var oModel = this.getOwnerComponent().getModel();
                var oOp = oModel.bindContext("/createRefNumber(...)");
                await oOp.execute();
                var oResult = oOp.getBoundContext().getObject();
                return oResult && oResult.value;
            },

            _readFileAsBase64: function (oFile) {
                return new Promise(function (resolve, reject) {
                    var oReader = new FileReader();
                    oReader.onload = function () { resolve(String(oReader.result).split(",")[1]); };
                    oReader.onerror = reject;
                    oReader.readAsDataURL(oFile);
                });
            },

            _buildDocumentPayload: function (oDoc, sRef, iIndex) {
                var oPayload = {
                    documentDisplayId: sRef + "-" + String(iIndex + 1).padStart(2, "0"),
                    tds: oDoc.tdsDecision || ""          // Agree / Disagree -> backend 'tds'
                };

                DOC_FIELDS.forEach(function (sKey) {
                    var v = oDoc[sKey];
                    if (v === undefined || v === null || v === "") { return; }
                    // only Edm.Decimal fields go as strings; integers and booleans keep their type
                    oPayload[sKey] = DECIMAL_FIELDS.indexOf(sKey) > -1 ? String(v) : v;
                });

                return oPayload;
            },

            _buildAttachmentPayloads: async function () {
                var aResult = [];
                var aEntries = Object.keys(this._mFiles);

                for (var i = 0; i < aEntries.length; i++) {
                    var sKey = aEntries[i];                       // "docID|slot"
                    var aParts = sKey.split("|");
                    var oDoc = this._aDocuments.filter(function (d) { return d.ID === aParts[0]; })[0];
                    if (!oDoc) { continue; }

                    var oFile = this._mFiles[sKey];
                    aResult.push({
                        attachmentDisplayId: String(this._docRef(oDoc)).substring(0, 30),  // links file to its FI
                        fileName: oFile.name,
                        mediaType: oFile.type || "application/octet-stream",
                        attachmentType: ATT_TYPES[aParts[1]],
                        content: await this._readFileAsBase64(oFile)
                    });
                }
                return aResult;
            },

            _submitRequest: async function () {

                var oView = this.getView();
                var oViewModel = oView.getModel("view");
                var oRequest = oView.getModel("request");
                var oModel = this.getOwnerComponent().getModel();
                var oRoleModel = this.getOwnerComponent().getModel("roleModel");

                oViewModel.setProperty("/busy", true);

                try {
                    // 1. reference number (server generated)
                    var sRef = await this._fetchRefNumber();
                    if (!sRef) { throw new Error("Reference number could not be generated."); }

                    // 2. total (single currency only; mixed currencies -> no meaningful sum)
                    var aCur = [];
                    var fTotal = 0;
                    this._aDocuments.forEach(function (d) {
                        if (aCur.indexOf(d.invoiceCurrency) === -1) { aCur.push(d.invoiceCurrency); }
                        fTotal += Number(d.amount || 0);
                    });
                    var bSingleCur = aCur.length === 1;

                    // 3. payload (deep create: request + documents + attachments, one $batch)
                    var oPayload = {
                        requestNumber: sRef,
                        requestDisplayId: oRequest.getProperty("/requestDisplayId"),
                        paymentFlow: this._getPaymentFlow(),
                        requestDate: oRequest.getProperty("/requestDate"),
                        requestedBy: (oRoleModel && (oRoleModel.getProperty("/userName") || oRoleModel.getProperty("/mailId")))
                            || oRequest.getProperty("/requestedBy"),
                        status: "Submitted",
                        remarks: oRequest.getProperty("/remarks") || "",
                        totalAmount: bSingleCur ? fTotal.toFixed(2) : null,
                        totalCurrency: bSingleCur ? aCur[0] : "MULTI",
                        documents: this._aDocuments.map(function (d, i) {
                            return this._buildDocumentPayload(d, sRef, i);
                        }.bind(this)),
                        attachments: await this._buildAttachmentPayloads()
                    };

                    // advance-only header fields (taken from first doc)
                    var oFirst = this._aDocuments[0];
                    if (oFirst.canAdvance) {
                        oPayload.location = oFirst.location || "";
                        oPayload.contactNo = oFirst.contactNo || "";
                        oPayload.contactMail = oFirst.contactMail || "";
                    }

                    var oList = oModel.bindList("/PaymentRequests", null, null, null, { $$updateGroupId: SUBMIT_GROUP });
                    var oContext = oList.create(oPayload);

                    // created() rejects if the server refused the create (submitBatch alone does not)
                    await Promise.all([
                        oModel.submitBatch(SUBMIT_GROUP),
                        oContext.created()
                    ]);

                    // 4. success -> reset the form
                    oRequest.setProperty("/status", "Submitted");
                    oRequest.setProperty("/statusState", "Warning");

                    MessageBox.success(
                        "Request submitted for approval.\nReference Number: " + sRef,
                        {
                            title: "Submitted",
                            onClose: function () { this._resetAfterSubmit(); }.bind(this)
                        }
                    );

                } catch (oError) {
                    oModel.resetChanges(SUBMIT_GROUP);
                    MessageBox.error("Submission failed: " + (oError.message || "Service error"));
                } finally {
                    oViewModel.setProperty("/busy", false);
                }
            },

            _resetAfterSubmit: function () {
                this.byId("advanceDocSelect").setSelectedKeys([]);
                this.byId("settlementDocSelect").setSelectedKeys([]);
                this.getView().getModel("request").setProperty("/remarks", "");
                this._aDocuments = [];
                this._mFiles = {};
                this._refreshDocuments();
                this._generateRequestIds();
            },


            // =========================================
            // CLEAR FORM
            // =========================================
            onClear: function () {

                MessageBox.confirm(
                    "Clear the current request and all documents?",
                    {
                        onClose: function (sAction) {

                            if (sAction !== MessageBox.Action.OK) {
                                return;
                            }

                            this.byId("advanceDocSelect").setSelectedKeys([]);
                            this.byId("settlementDocSelect").setSelectedKeys([]);

                            this.getView().getModel("request").setProperty("/remarks", "");

                            this._aDocuments = [];
                            this._mFiles = {};
                            this._refreshDocuments();

                            this._generateRequestIds();

                            MessageToast.show("Request cleared.");

                        }.bind(this)
                    }
                );
            }

        }
    );
});