package com.moviecountdown.widget.widget

sealed class WidgetData {
    abstract val id: Long
    abstract val title: String
    abstract val backdropUrl: String
    abstract val logoUrl: String?
    abstract val flipBackdrop: Boolean
}

data class MovieWidgetData(
    override val id: Long,
    override val title: String,
    override val backdropUrl: String,
    override val logoUrl: String?,
    override val flipBackdrop: Boolean = false,
    val releaseDate: String
) : WidgetData()

data class TvWidgetData(
    override val id: Long,
    override val title: String,
    override val backdropUrl: String,
    override val logoUrl: String?,
    override val flipBackdrop: Boolean = false,
    val seasonNumber: Int,
    val episodes: List<EpisodeData>
) : WidgetData()

data class EpisodeData(
    val seasonNumber: Int,
    val episodeNumber: Int,
    val name: String,
    val airDate: String?
)

data class CountdownParts(
    val days: Long,
    val hours: Long,
    val mins: Long,
    val secs: Long,
    val isPast: Boolean
)
