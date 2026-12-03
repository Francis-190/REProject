sap.ui.define([
    "sap/ui/core/mvc/Controller"
], function (Controller) {
    "use strict";

    return Controller.extend("importpaymentui.controller.Home", {

        onGoToRequest: function () {
            this.getOwnerComponent().getRouter().navTo("RouteMaterialService");
        },

        onGoToApprovals: function () {
            this.getOwnerComponent().getRouter().navTo("RouteApprover");
        }
    });
});