/// The columns that put series in an order one way round, with the id breaking ties so every row has one place.
macro_rules! ordered_by {
    (ascending, $key:literal) => {
        concat!($key, ", id")
    };
    (descending, $key:literal) => {
        concat!($key, " DESC, id DESC")
    };
}

macro_rules! beside {
    ($key:literal, $side:literal, $place:expr) => {
        concat!("(series.", $key, ", series.id) ", $side, " ", $place)
    };
}

/// The rows that come after a cursor's place in that order.
macro_rules! after_cursor {
    (ascending, $key:literal) => {
        $crate::catalog::series_order::beside!($key, ">", "(:after_key, :after_id)")
    };
    (descending, $key:literal) => {
        $crate::catalog::series_order::beside!($key, "<", "(:after_key, :after_id)")
    };
}

macro_rules! place_of_series {
    ($key:literal) => {
        concat!(
            "(SELECT placed.",
            $key,
            ", placed.id FROM series AS placed WHERE placed.id = :placed)"
        )
    };
}

/// The rows that come before the series bound as `:placed` in that order, whether or not the list holds it.
macro_rules! before_series {
    (ascending, $key:literal) => {
        $crate::catalog::series_order::beside!(
            $key,
            "<",
            $crate::catalog::series_order::place_of_series!($key)
        )
    };
    (descending, $key:literal) => {
        $crate::catalog::series_order::beside!(
            $key,
            ">",
            $crate::catalog::series_order::place_of_series!($key)
        )
    };
}

pub(crate) use after_cursor;
pub(crate) use before_series;
pub(crate) use beside;
pub(crate) use ordered_by;
pub(crate) use place_of_series;
