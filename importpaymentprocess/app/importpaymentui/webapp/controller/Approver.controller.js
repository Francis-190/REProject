sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/ui/model/Sorter",
    "sap/m/MessageBox",
    "sap/m/MessageToast"
], function (Controller, JSONModel, Filter, FilterOperator, Sorter, MessageBox, MessageToast) {
    "use strict";

    var APPROVAL_GROUP_ID = "approvalGroup";

    return Controller.extend("importpaymentui.controller.Approver", {

        onInit: function () {
            var oRoleModel = this.getOwnerComponent().getModel("roleModel");
            var sRole = (oRoleModel && oRoleModel.getProperty("/role")) || "";
            var bAuthorized = !!(oRoleModel && oRoleModel.getProperty("/isAuthorized"));

            var oViewModel = new JSONModel({
                isAuthorized: bAuthorized,
                currentRole: sRole,
                uiConfig: this._buildUiConfig(sRole, ""),

                // list
                pendingRequests: [],
                pendingCount: 0,

                // detail
                requestId: "",
                requestNumber: "",
                requestDisplayId: "",
                paymentFlow: "",
                requestDate: "",
                requestedBy: "",
                location: "",
                contactNo: "",
                contactMail: "",
                status: "",
                houseBank: "",
                tdsValue: "",
                totalAmount: "0.00",
                totalCurrency: "",
                remarks: "",
                houseBankList: [
                    { key: "HDFC001", text: "HDFC001 - HDFC Bank" },
                    { key: "ICICI001", text: "ICICI001 - ICICI Bank" },
                    { key: "SBI001", text: "SBI001 - State Bank of India" },
                    { key: "CITI001", text: "CITI001 - Citibank" }
                ],
                documents: [],
                approvals: [],
                busy: false
            });

            this.getView().setModel(oViewModel, "viewModel");

            if (bAuthorized) {
                this._loadRequestList();
            }

            // reload the list every time the approver route is opened
            // (the view is cached, so onInit runs only once).
            // Replace "approver" with the route name from your manifest.json if different.
            var oRouter = this.getOwnerComponent().getRouter && this.getOwnerComponent().getRouter();
            var oRoute = oRouter && oRouter.getRoute("approver");
            if (oRoute) {
                oRoute.attachPatternMatched(function () {
                    if (this.getView().getModel("viewModel").getProperty("/isAuthorized")) {
                        this._loadRequestList();
                    }
                }, this);
            }
        },

        /* ================= ROLE & DYNAMIC SCREEN CONFIG ================= */

        _getRole: function () {
            var oRoleModel = this.getOwnerComponent().getModel("roleModel");
            return (oRoleModel && oRoleModel.getProperty("/role")) || "";
        },

        _getApproverName: function () {
            var oRoleModel = this.getOwnerComponent().getModel("roleModel");
            return (oRoleModel && (oRoleModel.getProperty("/userName") || oRoleModel.getProperty("/mailId"))) || "";
        },

        _buildUiConfig: function (sRole, sFlow) {
            var bIsTDS = sRole === "TDS";
            var bIsAP = sRole === "AP";
            var bIsTreasury = sRole === "Treasury";

            var bIsMaterial = sFlow === "MaterialSettlement" || sFlow === "MaterialAdvance";
            var bIsService = sFlow === "ServiceSettlement" || sFlow === "ServiceAdvance";
            var bIsAdvance = sFlow === "MaterialAdvance" || sFlow === "ServiceAdvance";
            var bIsSettlement = sFlow === "MaterialSettlement" || sFlow === "ServiceSettlement";

            var sScreenTitle = "Import Payment Approval";
            var iApprovalLevel = 1;

            if (bIsTDS) {
                sScreenTitle = "Approver Screen - TDS Team";
                iApprovalLevel = 1;
            } else if (bIsAP) {
                sScreenTitle = "Approver Screen - AP";
                iApprovalLevel = sFlow === "ServiceAdvance" ? 2 : 1;
            } else if (bIsTreasury) {
                if (sFlow === "ServiceAdvance") {
                    sScreenTitle = "Approver Screen - Finance Treasury Team";
                    iApprovalLevel = 3;
                } else if (sFlow === "MaterialAdvance") {
                    sScreenTitle = "Approver Screen - Treasury Team";
                    iApprovalLevel = 2;
                } else {
                    sScreenTitle = "Approver Screen Treasury";
                    iApprovalLevel = 1;
                }
            }

            var bShowTdsValue = bIsService && bIsAdvance;
            var bTdsValueEditable = bShowTdsValue && bIsTDS;
            var bFiDocumentEditable = (bIsAP && bIsAdvance) || (bIsTreasury && sFlow === "MaterialAdvance");

            return {
                role: sRole,
                paymentFlow: sFlow,
                screenTitle: sScreenTitle,
                approvalLevel: iApprovalLevel,
                isTDS: bIsTDS,
                isAP: bIsAP,
                isTreasury: bIsTreasury,

                showTotalAmount: bIsAdvance,
                totalAmountHint: bIsTDS ? "(Sum of individual Line items - Auto)" : "Auto fetch from TDS / Line items",
                showTdsValue: bShowTdsValue,
                tdsValueEditable: bTdsValueEditable,
                tdsValueHint: bTdsValueEditable ? "(Manual)" : "Auto fetch from TDS Approver screen",

                fiDocumentEditable: bFiDocumentEditable,
                houseBankVisible: bIsTreasury,
                houseBankEditable: bIsTreasury,

                showLineItem: sFlow === "MaterialSettlement",
                showAmountColumn: bIsSettlement || (bIsMaterial && bIsAdvance),
                showPaymentDueDate: bIsSettlement,
                showLastMaterialDeliveryDate: sFlow === "MaterialSettlement",
                showLastServiceCompletionDate: sFlow === "ServiceSettlement",
                showCreditNoteDetails: bIsSettlement,
                showImportCustomsColumns: sFlow === "MaterialSettlement",
                showServiceColumns: bIsService,
                showAdvanceRequestColumns: bIsAdvance
            };
        },

        _refreshUiConfig: function () {
            var oViewModel = this.getView().getModel("viewModel");
            var sRole = this._getRole();
            var sFlow = oViewModel.getProperty("/paymentFlow") || "";
            oViewModel.setProperty("/currentRole", sRole);
            oViewModel.setProperty("/uiConfig", this._buildUiConfig(sRole, sFlow));
        },

        /* ================= HELPERS ================= */

        _getODataModel: function () {
            return this.getOwnerComponent().getModel() || this.getView().getModel();
        },

        _getNav: function () {
            return this.byId("approverNav");
        },

        formatStatusState: function (sStatus) {
            switch (sStatus) {
                case "Approved":
                case "Paid":
                    return "Success";
                case "Rejected":
                    return "Error";
                case "In Approval":
                case "Submitted":
                    return "Warning";
                default:
                    return "Information";
            }
        },

        /* ================= LIST ================= */

        _loadRequestList: function () {
            var oODataModel = this._getODataModel();
            var oViewModel = this.getView().getModel("viewModel");

            if (!oODataModel) {
                return;
            }

            this._refreshUiConfig();
            oViewModel.setProperty("/busy", true);

            var oPendingFilter = new Filter({
                filters: [
                    new Filter("status", FilterOperator.EQ, "Submitted"),
                    new Filter("status", FilterOperator.EQ, "In Approval")
                ],
                and: false
            });

            var oListBinding = oODataModel.bindList(
                "/PaymentRequests",
                undefined,
                [new Sorter("requestDate", true)],
                oPendingFilter,
                {
                    $select: "ID,requestNumber,requestDisplayId,status,paymentFlow,requestDate,requestedBy,totalAmount,totalCurrency"
                }
            );

            oListBinding.requestContexts(0, 200).then(function (aContexts) {
                var aRequests = aContexts.map(function (oContext) {
                    return Object.assign({}, oContext.getObject());
                });
                oViewModel.setProperty("/pendingRequests", aRequests);
                oViewModel.setProperty("/pendingCount", aRequests.length);
            }).catch(function (oError) {
                MessageBox.error("Failed to load payment requests: " + (oError.message || "Service error"));
            }).finally(function () {
                oViewModel.setProperty("/busy", false);
            });
        },

        onRefreshList: function () {
            this._loadRequestList();
        },

        onSearch: function (oEvent) {
            var sQuery = (oEvent.getParameter("newValue") !== undefined
                ? oEvent.getParameter("newValue")
                : oEvent.getParameter("query")) || "";
            var oBinding = this.byId("pendingTable").getBinding("items");
            var aFilters = [];

            if (sQuery) {
                aFilters.push(new Filter({
                    filters: [
                        new Filter("requestNumber", FilterOperator.Contains, sQuery),
                        new Filter("requestDisplayId", FilterOperator.Contains, sQuery),
                        new Filter("requestedBy", FilterOperator.Contains, sQuery),
                        new Filter("paymentFlow", FilterOperator.Contains, sQuery)
                    ],
                    and: false
                }));
            }
            oBinding.filter(aFilters);
        },

        onRequestPress: function (oEvent) {
            var oRequest = oEvent.getSource().getBindingContext("viewModel").getObject();
            this._loadRequestDetail(oRequest);
        },

        /* ================= DETAIL ================= */

        _loadRequestDetail: function (oListEntry) {
            var oODataModel = this._getODataModel();
            var oViewModel = this.getView().getModel("viewModel");
            var that = this;

            if (!oODataModel) {
                MessageBox.error("OData V4 service model is not initialized.");
                return;
            }

            this._resetDetail();
            oViewModel.setProperty("/busy", true);

            var sPath = "/PaymentRequests('" + oListEntry.ID + "')";

            this._oDetailBinding = oODataModel.bindContext(sPath, undefined, {
                $expand: "documents,approvals",
                $$updateGroupId: APPROVAL_GROUP_ID
            });

            this._oDetailBinding.requestObject().then(function (oRequest) {
                if (!oRequest) {
                    MessageBox.error("Request details not found.");
                    return;
                }

                var aDocuments = (oRequest.documents || []).map(function (oDoc) {
                    return Object.assign({}, oDoc);
                });

                var sFirstTdsValue = (aDocuments.length > 0 && aDocuments[0].tdsValue != null)
                    ? String(aDocuments[0].tdsValue)
                    : "";

                var sFlow = oRequest.paymentFlow || oListEntry.paymentFlow || "";

                oViewModel.setProperty("/requestId", oRequest.ID);
                oViewModel.setProperty("/requestNumber", oRequest.requestNumber || oListEntry.requestNumber || "");
                oViewModel.setProperty("/requestDisplayId", oRequest.requestDisplayId || "");
                oViewModel.setProperty("/paymentFlow", sFlow);
                oViewModel.setProperty("/requestDate", oRequest.requestDate || "");
                oViewModel.setProperty("/requestedBy", oRequest.requestedBy || "");
                oViewModel.setProperty("/location", oRequest.location || "");
                oViewModel.setProperty("/contactNo", oRequest.contactNo || "");
                oViewModel.setProperty("/contactMail", oRequest.contactMail || "");
                oViewModel.setProperty("/status", oRequest.status || "");
                oViewModel.setProperty("/houseBank", oRequest.houseBank || "");
                oViewModel.setProperty("/tdsValue", sFirstTdsValue);
                oViewModel.setProperty("/totalAmount", oRequest.totalAmount != null ? String(oRequest.totalAmount) : "0.00");
                oViewModel.setProperty("/totalCurrency", oRequest.totalCurrency || "");
                oViewModel.setProperty("/remarks", oRequest.remarks || "");
                oViewModel.setProperty("/documents", aDocuments);
                oViewModel.setProperty("/approvals", oRequest.approvals || []);

                that._refreshUiConfig();
                that._getNav().to(that.byId("detailPage"));
            }).catch(function (oError) {
                MessageBox.error("Error fetching request details: " + (oError.message || "Service error"));
            }).finally(function () {
                oViewModel.setProperty("/busy", false);
            });
        },

        _resetDetail: function () {
            var oModel = this.getView().getModel("viewModel");

            oModel.setProperty("/requestId", "");
            oModel.setProperty("/requestNumber", "");
            oModel.setProperty("/requestDisplayId", "");
            oModel.setProperty("/paymentFlow", "");
            oModel.setProperty("/requestDate", "");
            oModel.setProperty("/requestedBy", "");
            oModel.setProperty("/location", "");
            oModel.setProperty("/contactNo", "");
            oModel.setProperty("/contactMail", "");
            oModel.setProperty("/status", "");
            oModel.setProperty("/houseBank", "");
            oModel.setProperty("/tdsValue", "");
            oModel.setProperty("/totalAmount", "0.00");
            oModel.setProperty("/totalCurrency", "");
            oModel.setProperty("/remarks", "");
            oModel.setProperty("/documents", []);
            oModel.setProperty("/approvals", []);
            this._refreshUiConfig();
        },

        onNavBack: function () {
            this._getNav().back();
            this._resetDetail();
            this._oDetailBinding = null;
        },

        /* ================= APPROVE / REJECT ================= */

        onApprove: function () {
            this._handleApprovalAction("Approved");
        },

        onReject: function () {
            this._handleApprovalAction("Rejected");
        },

        _handleApprovalAction: function (sActionType) {
            var that = this;
            var oODataModel = this._getODataModel();
            var oModel = this.getView().getModel("viewModel");
            var oUiConfig = oModel.getProperty("/uiConfig") || {};

            var sRequestId = oModel.getProperty("/requestId");
            var sRequestNumber = oModel.getProperty("/requestNumber");
            var sRemarks = oModel.getProperty("/remarks");
            var sHouseBank = oModel.getProperty("/houseBank");
            var sTdsValue = oModel.getProperty("/tdsValue");
            var aDocuments = oModel.getProperty("/documents") || [];

            if (!sRequestId || !this._oDetailBinding) {
                MessageBox.error("No request is open.");
                return;
            }

            if (!sRemarks || !sRemarks.trim()) {
                MessageBox.error("Remarks are mandatory.");
                return;
            }

            if (sActionType === "Approved") {
                if (oUiConfig.houseBankEditable && (!sHouseBank || !sHouseBank.trim())) {
                    MessageBox.error("Please select or enter House Bank before approving.");
                    return;
                }
                if (oUiConfig.tdsValueEditable && (sTdsValue === "" || sTdsValue == null || isNaN(Number(sTdsValue)))) {
                    MessageBox.error("Please enter a valid TDS Value before approving.");
                    return;
                }
                if (oUiConfig.fiDocumentEditable) {
                    var bMissingFiDoc = aDocuments.some(function (oDoc) {
                        return !oDoc.fiDocument || !String(oDoc.fiDocument).trim();
                    });
                    if (bMissingFiDoc) {
                        MessageBox.error("Please enter a valid FI Document (F-47) for all line items before approving.");
                        return;
                    }
                }
            }

            var bApprove = sActionType === "Approved";
            var sConfirmMsg = bApprove
                ? "Are you sure you want to approve request " + sRequestNumber + "?"
                : "Are you sure you want to reject request " + sRequestNumber + "?";

            MessageBox.confirm(sConfirmMsg, {
                title: bApprove ? "Confirm Approval" : "Confirm Rejection",
                actions: [MessageBox.Action.OK, MessageBox.Action.CANCEL],
                onClose: function (sDialogAction) {
                    if (sDialogAction !== MessageBox.Action.OK) {
                        return;
                    }

                    oModel.setProperty("/busy", true);

                    var sRequestPath = "/PaymentRequests('" + sRequestId + "')";
                    var oRequestContext = that._oDetailBinding.getBoundContext();

                    // Only Treasury sets final "Approved"; TDS & AP move request to "In Approval"
                    var sNextStatus = sActionType;
                    if (bApprove && !oUiConfig.isTreasury) {
                        sNextStatus = "In Approval";
                    }

                    oRequestContext.setProperty("status", sNextStatus);
                    oRequestContext.setProperty("remarks", sRemarks.trim());

                    if (oUiConfig.houseBankEditable) {
                        oRequestContext.setProperty("houseBank", sHouseBank ? sHouseBank.trim() : "");
                    }

                    var oApprovalsList = oODataModel.bindList(
                        sRequestPath + "/approvals",
                        undefined,
                        undefined,
                        undefined,
                        { $$updateGroupId: APPROVAL_GROUP_ID }
                    );

                    var oApprovalContext = oApprovalsList.create({
                        level: oUiConfig.approvalLevel || 1,
                        role: oUiConfig.role || "Treasury",
                        approver: that._getApproverName(),
                        action: sActionType,
                        remarks: sRemarks.trim(),
                        actionDate: new Date().toISOString()
                    });

                    // created() rejects if the server refused the create (submitBatch alone does not)
                    Promise.all([
                        oODataModel.submitBatch(APPROVAL_GROUP_ID),
                        oApprovalContext.created()
                    ]).then(function () {
                        MessageToast.show("Request " + sRequestNumber + " " + sActionType.toLowerCase() + " successfully.");
                        that.onNavBack();
                        that._loadRequestList();
                    }).catch(function (oError) {
                        MessageBox.error("Failed to submit " + sActionType.toLowerCase() + ": " + (oError.message || "Batch error"));
                    }).finally(function () {
                        oModel.setProperty("/busy", false);
                    });
                }
            });
        }

    });
});