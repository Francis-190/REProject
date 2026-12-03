sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "sap/ui/model/FilterType",
    "sap/m/MessageBox",
    "sap/m/MessageToast",
    "sap/base/Log"
], function (Controller, JSONModel, Filter, FilterOperator, FilterType, MessageBox, MessageToast, Log) {
    "use strict";

    var EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    var ROLES = ["TDS", "AP", "Treasury"];
    var UPDATE_GROUP = "changes";   // must match "updateGroupId" in manifest.json

    return Controller.extend("userallocation.controller.User_Allocation", {

        onInit: function () {
            this.getView().setModel(new JSONModel({ hasSelection: false }), "view");
            this._sSearch = "";
            this._sRole = "ALL";
        },

        onAfterRendering: function () {
            var oBinding = this._getBinding();

            // If this logs an error, edits are going out immediately instead of waiting for Save
            if (oBinding && oBinding.getUpdateGroupId() !== UPDATE_GROUP) {
                Log.error("RoleTable uses update group '" + oBinding.getUpdateGroupId() +
                    "' instead of '" + UPDATE_GROUP + "'. Check $$updateGroupId in the view and updateGroupId in manifest.json.");
            }
        },

        // ─── FORMATTERS ───────────────────────────────────────────────

        formatNameValueState: function (sName) {
            return sName && sName.trim() ? "Success" : "None";
        },

        formatMailValueState: function (sMail) {
            if (!sMail) return "None";
            return EMAIL_REGEX.test(sMail) ? "Success" : "Error";
        },

        formatRoleIcon: function (sRole) {
            switch (sRole) {
                case "TDS":      return "sap-icon://document-text";
                case "AP":       return "sap-icon://money-bills";
                case "Treasury": return "sap-icon://wallet";
                default:         return "";
            }
        },

        // ─── SEARCH & FILTER ──────────────────────────────────────────

        onSearch: function (oEvent) {
            var sValue = oEvent.getParameter("newValue");
            this._sSearch = (sValue === undefined ? oEvent.getParameter("query") : sValue || "").trim();

            // debounce: avoid one request per keystroke
            clearTimeout(this._iSearchTimer);
            this._iSearchTimer = setTimeout(this._applyFilters.bind(this), 300);
        },

        onRoleFilterChange: function (oEvent) {
            this._sRole = oEvent.getSource().getSelectedKey();
            this._applyFilters();
        },

        _applyFilters: function () {
            var oBinding = this._getBinding();
            if (!oBinding) return;

            // V4 does not allow filtering while there are unsaved changes
            if (oBinding.hasPendingChanges()) {
                MessageToast.show("Save or discard your changes before searching");
                return;
            }

            var aFilters = [];

            if (this._sSearch) {
                aFilters.push(new Filter({
                    filters: [
                        new Filter("name", FilterOperator.Contains, this._sSearch),
                        new Filter("mailId", FilterOperator.Contains, this._sSearch)
                    ],
                    and: false
                }));
            }

            if (this._sRole && this._sRole !== "ALL") {
                aFilters.push(new Filter("role", FilterOperator.EQ, this._sRole));
            }

            oBinding.filter(aFilters, FilterType.Application);
        },

        // ─── SELECTION ────────────────────────────────────────────────

        onSelectionChange: function () {
            var bSelected = this.byId("RoleTable").getSelectedItems().length > 0;
            this.getView().getModel("view").setProperty("/hasSelection", bSelected);
        },

        // ─── CREATE ───────────────────────────────────────────────────

        onCreateRow: function () {
            var oBinding = this._getBinding();

            if (!oBinding) {
                MessageToast.show("Table binding not ready");
                return;
            }

            oBinding.create({
                name: "",
                mailId: "",
                role: ROLES[0]
            }, true);   // true = skip refresh after create
        },

        // ─── SAVE ─────────────────────────────────────────────────────

        onSave: function () {
            var oView = this.getView();
            var oModel = oView.getModel();
            var oBinding = this._getBinding();

            if (!oModel.hasPendingChanges(UPDATE_GROUP)) {
                MessageToast.show("No changes to save");
                return;
            }

            // Validate every row currently in the table
            var aContexts = oBinding.getCurrentContexts().filter(Boolean);
            var bValid = aContexts.every(function (oCtx) {
                var sName = (oCtx.getProperty("name") || "").trim();
                var sMail = (oCtx.getProperty("mailId") || "").trim();
                var sRole = oCtx.getProperty("role");

                return sName && EMAIL_REGEX.test(sMail) && ROLES.indexOf(sRole) !== -1;
            });

            if (!bValid) {
                MessageBox.error("Please enter a name, a valid email address and a role (TDS / AP / Treasury) for every row.");
                return;
            }

            oView.setBusy(true);

            oModel.submitBatch(UPDATE_GROUP).then(function () {
                oView.setBusy(false);

                // failed requests stay pending
                if (oModel.hasPendingChanges(UPDATE_GROUP)) {
                    MessageBox.error("Some records could not be saved. Please check and retry.");
                } else {
                    MessageToast.show("Saved successfully");
                }
            }).catch(function (oError) {
                oView.setBusy(false);
                MessageBox.error((oError && oError.message) || "Save failed. Please try again.");
            });
        },

        // ─── DISCARD ──────────────────────────────────────────────────

        onDiscard: function () {
            var oModel = this.getView().getModel();

            if (!oModel.hasPendingChanges(UPDATE_GROUP)) {
                return;
            }

            MessageBox.confirm("Discard unsaved changes?", {
                onClose: function (sAction) {
                    if (sAction === MessageBox.Action.OK) {
                        oModel.resetChanges(UPDATE_GROUP);
                        MessageToast.show("Changes discarded");
                    }
                }
            });
        },

        // ─── DELETE ───────────────────────────────────────────────────

        onDelete: function () {
            var oTable = this.byId("RoleTable");
            var aContexts = oTable.getSelectedContexts();

            if (!aContexts.length) return;

            aContexts.forEach(function (oCtx) {
                // queued in the "changes" group: nothing is sent until Save
                oCtx.delete(UPDATE_GROUP).catch(function () {
                    // rejected when the change is discarded or fails;
                    // failures are reported by the Save handler
                });
            });

            oTable.removeSelections(true);
            this.getView().getModel("view").setProperty("/hasSelection", false);
            MessageToast.show(aContexts.length + " row(s) marked for deletion. Click Save to apply.");
        },

        // ─── REFRESH ──────────────────────────────────────────────────

        onRefresh: function () {
            var oModel = this.getView().getModel();
            var oBinding = this._getBinding();

            var fnRefresh = function () {
                oBinding.refresh();
                MessageToast.show("Data refreshed");
            };

            // V4 refresh is not allowed with pending changes
            if (oModel.hasPendingChanges(UPDATE_GROUP)) {
                MessageBox.confirm("Refreshing will discard unsaved changes. Continue?", {
                    onClose: function (sAction) {
                        if (sAction === MessageBox.Action.OK) {
                            oModel.resetChanges(UPDATE_GROUP);
                            fnRefresh();
                        }
                    }
                });
                return;
            }

            fnRefresh();
        },

        // ─── HELPERS ──────────────────────────────────────────────────

        _getBinding: function () {
            return this.byId("RoleTable").getBinding("items");
        }
    });
});