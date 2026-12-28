package app.omnileaf

internal interface TextStore {
    fun snapshot(): Map<String, String>

    fun write(values: Map<String, String?>)
}
