package com.moviecountdown.widget

import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.moviecountdown.widget.widget.CountdownWidget

@CapacitorPlugin(name = "WidgetRefresh")
class WidgetRefreshPlugin : Plugin() {

    @PluginMethod
    fun refresh(call: PluginCall) {
        CountdownWidget.updateAllWidgets(context)
        CountdownWidget.ensureRunning(context)
        call.resolve()
    }
}
