sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/ui/core/format/DateFormat",
    "sap/ui/core/format/NumberFormat",
    "sap/m/MessageToast",
    "sap/m/MessageBox"
], function (Controller, JSONModel, Filter, FilterOperator, DateFormat, NumberFormat, MessageToast, MessageBox) {
    "use strict";

    /* ------------------------------------------------------------------
     * Adjust this block to match your OData service.
     * ------------------------------------------------------------------ */
    var CONFIG = {
        homeRoute: "RouteHome",
        requestRoute: "RouteMaterialService",
        approverRoute: "RouteApprover",

        requestEntitySet: "/PaymentRequestSet",
        approvalEntitySet: "/ApprovalSet",

        // OData property names
        fields: {
            requestNumber: "RequestNumber",
            displayId: "RequestDisplayId",
            paymentFlow: "PaymentFlow",
            totalAmount: "TotalAmount",
            currency: "TotalCurrency",
            requestDate: "RequestDate",
            status: "Status",
            createdBy: "CreatedBy"
        },

        // Status code -> label, value state, counter key
        statusMap: {
            DRAFT:       { text: "Draft",       state: "None",        counter: "draftCount" },
            SUBMITTED:   { text: "Submitted",   state: "Warning",     counter: "submittedCount" },
            IN_APPROVAL: { text: "In Approval", state: "Information", counter: "inApprovalCount" },
            APPROVED:    { text: "Approved",    state: "Success",     counter: "approvedCount" },
            REJECTED:    { text: "Rejected",    state: "Error",       counter: "rejectedCount" },
            PAID:        { text: "Paid",        state: "Success",     counter: "paidCount" }
        },

        pendingApprovalStatus: "PENDING"
    };

    var oDateFormat = DateFormat.getDateInstance({ style: "medium" });
    var oAmountFormat = NumberFormat.getFloatInstance({
        minFractionDigits: 2,
        maxFractionDigits: 2
    });

    return Controller.extend("importpaymentui.controller.Home", {

        /* =========================================================
         * Lifecycle
         * ========================================================= */

        onInit: function () {
            this._oRouter = this.getOwnerComponent().getRouter();

            this.getView().setModel(this._createEmptyDashboardModel(), "dashboard");

            // roleModel is normally set by Component.js; provide a safe fallback
            if (!this.getView().getModel("roleModel")) {
                this.getView().setModel(
                    new JSONModel({ userName: "", role: "" }),
                    "roleModel"
                );
            }

            // Reload data every time the home page is shown
            var oRoute = this._oRouter.getRoute(CONFIG.homeRoute);
            if (oRoute) {
                oRoute.attachPatternMatched(this._onHomeMatched, this);
            } else {
                this._loadDashboard();
            }
        },

        /* =========================================================
         * Navigation
         * ========================================================= */

        onGoToRequest: function () {
            this._oRouter.navTo(CONFIG.requestRoute);
        },

        onGoToApprovals: function () {
            this._oRouter.navTo(CONFIG.approverRoute);
        },

        /* =========================================================
         * Refresh
         * ========================================================= */

        onRefreshDashboard: function () {
            this._loadDashboard(true);
        },

        /* =========================================================
         * Data loading
         * ========================================================= */

        _onHomeMatched: function () {
            this._loadDashboard();
        },

        _createEmptyDashboardModel: function () {
            return new JSONModel({
                myRequestCount: 0,
                pendingApprovalCount: 0,
                draftCount: 0,
                submittedCount: 0,
                inApprovalCount: 0,
                approvedCount: 0,
                rejectedCount: 0,
                paidCount: 0,
                requests: []
            });
        },

        _loadDashboard: function (bShowToast) {
            var oView = this.getView();
            var oODataModel = this.getOwnerComponent().getModel();

            if (!oODataModel) {
                MessageBox.error("The data service is not available.");
                return;
            }

            oView.setBusy(true);

            Promise.all([
                this._readRequests(oODataModel),
                this._readPendingApprovalCount(oODataModel)
            ]).then(function (aResults) {
                var aRequests = aResults[0];
                var iPendingApprovals = aResults[1];

                this._applyDashboardData(aRequests, iPendingApprovals);

                if (bShowToast) {
                    MessageToast.show("Dashboard refreshed");
                }
            }.bind(this)).catch(function (oError) {
                MessageBox.error(this._getErrorMessage(oError));
            }.bind(this)).finally(function () {
                oView.setBusy(false);
            });
        },

        _readRequests: function (oODataModel) {
            var F = CONFIG.fields;
            var aFilters = [];
            var sUser = this.getView().getModel("roleModel").getProperty("/userId");

            // Only the current user's requests (if the user id is known)
            if (sUser) {
                aFilters.push(new Filter(F.createdBy, FilterOperator.EQ, sUser));
            }

            return new Promise(function (resolve, reject) {
                oODataModel.read(CONFIG.requestEntitySet, {
                    filters: aFilters,
                    sorters: [new sap.ui.model.Sorter(F.requestDate, true)],
                    success: function (oData) {
                        resolve(oData.results || []);
                    },
                    error: reject
                });
            });
        },

        _readPendingApprovalCount: function (oODataModel) {
            var aFilters = [
                new Filter(CONFIG.fields.status, FilterOperator.EQ, CONFIG.pendingApprovalStatus)
            ];

            return new Promise(function (resolve) {
                oODataModel.read(CONFIG.approvalEntitySet + "/$count", {
                    filters: aFilters,
                    success: function (vCount) {
                        resolve(parseInt(vCount, 10) || 0);
                    },
                    // A failing approvals count should not break the whole page
                    error: function () {
                        resolve(0);
                    }
                });
            });
        },

        /* =========================================================
         * Mapping
         * ========================================================= */

        _applyDashboardData: function (aRawRequests, iPendingApprovals) {
            var F = CONFIG.fields;
            var oData = this._createEmptyDashboardModel().getData();

            oData.myRequestCount = aRawRequests.length;
            oData.pendingApprovalCount = iPendingApprovals;

            oData.requests = aRawRequests.map(function (oItem) {
                var sCode = oItem[F.status];
                var oStatus = CONFIG.statusMap[sCode] || { text: sCode || "Unknown", state: "None" };

                if (oStatus.counter) {
                    oData[oStatus.counter] += 1;
                }

                return {
                    requestNumber: oItem[F.requestNumber],
                    requestDisplayId: oItem[F.displayId],
                    paymentFlow: oItem[F.paymentFlow],
                    totalAmount: oAmountFormat.format(Number(oItem[F.totalAmount]) || 0),
                    totalCurrency: oItem[F.currency],
                    requestDate: oItem[F.requestDate] ? oDateFormat.format(oItem[F.requestDate]) : "",
                    status: oStatus.text,
                    statusState: oStatus.state
                };
            });

            this.getView().getModel("dashboard").setData(oData);
        },

        /* =========================================================
         * Helpers
         * ========================================================= */

        _getErrorMessage: function (oError) {
            var sDefault = "Unable to load the dashboard. Please try again.";

            try {
                if (oError && oError.responseText) {
                    var oBody = JSON.parse(oError.responseText);
                    return (oBody.error && oBody.error.message && oBody.error.message.value) || sDefault;
                }
            } catch (e) {
                // fall through to default
            }
            return sDefault;
        }
    });
});