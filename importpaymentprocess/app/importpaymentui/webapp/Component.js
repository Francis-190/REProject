sap.ui.define([
    "sap/ui/core/UIComponent",
    "sap/ui/model/json/JSONModel",
    "sap/ui/model/Filter",
    "sap/ui/model/FilterOperator",
    "importpaymentui/model/models"
], (UIComponent, JSONModel, Filter, FilterOperator, models) => {
    "use strict";

    // used only when the app runs locally (localhost) and no logged-in user is found.
    // Put a mailId that exists in your RoleAssignment table.
    const DEV_MAIL = "francisajay.ds@laderatechnology.com";

    return UIComponent.extend("importpaymentui.Component", {
        metadata: {
            manifest: "json",
            interfaces: [
                "sap.ui.core.IAsyncContentCreation"
            ]
        },

        init() {
            // call the base component's init function
            UIComponent.prototype.init.apply(this, arguments);

            // set the device model
            this.setModel(models.createDeviceModel(), "device");

            // role model: defaults first, filled in after RoleAssignment is read
            this.setModel(new JSONModel({
                isAuthorized: false,
                role: "",
                mailId: "",
                userName: ""
            }), "roleModel");

            // start routing only after the role is known, because Approver.controller.js
            // reads roleModel once in onInit
            this._loadRole().finally(() => {
                this.getRouter().initialize();
            });
        },

        // =========================================
        // CURRENT USER
        // =========================================
        _getCurrentUser: async function () {

            // 1. Fiori Launchpad / Work Zone
            try {
                if (sap.ushell && sap.ushell.Container) {
                    const oUser = sap.ushell.Container.getService("UserInfo").getUser();
                    const sMail = oUser.getEmail && oUser.getEmail();
                    if (sMail) {
                        return { mail: sMail, name: oUser.getFullName() || sMail };
                    }
                }
            } catch (e) { /* not running in a launchpad */ }

            // 2. Approuter user-api (standalone approuter / managed approuter)
            try {
                const oResponse = await fetch("/user-api/currentUser");
                if (oResponse.ok) {
                    const oUser = await oResponse.json();
                    const sMail = oUser.email || oUser.name;
                    if (sMail) {
                        return {
                            mail: sMail,
                            name: [oUser.firstname, oUser.lastname].filter(Boolean).join(" ") || sMail
                        };
                    }
                }
            } catch (e) { /* endpoint not available */ }

            // 3. local development
            if (location.hostname === "localhost") {
                return { mail: DEV_MAIL, name: "Local User" };
            }

            return { mail: "", name: "" };
        },

        // =========================================
        // ROLE FROM RoleAssignment
        // =========================================
        _loadRole: async function () {

            const oRoleModel = this.getModel("roleModel");

            try {
                const oUser = await this._getCurrentUser();

                oRoleModel.setProperty("/mailId", oUser.mail);
                oRoleModel.setProperty("/userName", oUser.name);

                if (!oUser.mail) {
                    return;     // isAuthorized stays false
                }

                const oBinding = this.getModel().bindList(
                    "/RoleAssignment",
                    null,
                    null,
                    new Filter({
                        path: "mailId",
                        operator: FilterOperator.EQ,
                        value1: oUser.mail,
                        caseSensitive: false
                    })
                );

                const aContexts = await oBinding.requestContexts(0, 1);

                if (aContexts.length) {
                    const oRow = aContexts[0].getObject();
                    oRoleModel.setProperty("/role", oRow.role || "");
                    oRoleModel.setProperty("/isAuthorized", !!oRow.role);
                    if (oRow.name) {
                        oRoleModel.setProperty("/userName", oRow.name);
                    }
                }
            } catch (oError) {
                // role could not be read -> user sees "Access Not Assigned"
                console.error("Could not load role assignment", oError);
            }
        }
    });
});