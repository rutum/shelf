import SwiftUI
import SwiftData
import Charts

struct StatsView: View {
    @Query private var books: [Book]

    private var year: Int { Calendar.current.component(.year, from: .now) }

    private var finished: [Book] { books.filter { $0.status == .finished } }
    private var finishedThisYear: [Book] {
        finished.filter { $0.dateFinished.map { Calendar.current.component(.year, from: $0) == year } ?? false }
    }
    private var pagesRead: Int { finished.reduce(0) { $0 + $1.pageCount } }
    private var avgRating: Double {
        let rated = finished.filter { $0.rating > 0 }
        return rated.isEmpty ? 0 : Double(rated.reduce(0) { $0 + $1.rating }) / Double(rated.count)
    }

    private var perMonth: [(month: Int, count: Int)] {
        (1...12).map { m in
            (m, finishedThisYear.filter {
                Calendar.current.component(.month, from: $0.dateFinished ?? .now) == m }.count)
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 12) {
                    tile("\(finishedThisYear.count)", "Read in \(year)")
                    tile("\(finished.count)", "Read all time")
                    tile("\(pagesRead)", "Pages read")
                    tile(avgRating > 0 ? String(format: "%.1f", avgRating) : "-", "Average rating")
                }
                .padding(.horizontal)

                VStack(alignment: .leading) {
                    Text("Books finished per month, \(String(year))").font(.headline)
                    Chart(perMonth, id: \.month) { item in
                        BarMark(x: .value("Month", Calendar.current.shortMonthSymbols[item.month - 1]),
                                y: .value("Books", item.count))
                            .foregroundStyle(.indigo)
                    }
                    .frame(height: 200)
                }
                .padding()
            }
            .navigationTitle("Stats")
        }
    }

    private func tile(_ value: String, _ label: String) -> some View {
        VStack {
            Text(value).font(.largeTitle.bold()).foregroundStyle(.indigo)
            Text(label).font(.caption).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
        .padding()
        .background(.indigo.opacity(0.1), in: RoundedRectangle(cornerRadius: 12))
    }
}
