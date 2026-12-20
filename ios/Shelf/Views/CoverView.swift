import SwiftUI

struct CoverView: View {
    let book: Book

    var body: some View {
        Group {
            if let s = book.coverURL, let url = URL(string: s) {
                AsyncImage(url: url) { phase in
                    switch phase {
                    case .success(let img): img.resizable().scaledToFill()
                    default: placeholder
                    }
                }
            } else {
                placeholder
            }
        }
        .aspectRatio(2/3, contentMode: .fit)
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .shadow(color: .black.opacity(0.25), radius: 4, y: 2)
    }

    private var placeholder: some View {
        ZStack {
            LinearGradient(colors: [.indigo, .purple], startPoint: .topLeading, endPoint: .bottomTrailing)
            Text(book.title)
                .font(.caption.bold())
                .multilineTextAlignment(.center)
                .foregroundStyle(.white)
                .padding(8)
        }
    }
}

struct StarRating: View {
    @Binding var rating: Int
    var body: some View {
        HStack(spacing: 4) {
            ForEach(1...5, id: \.self) { i in
                Image(systemName: i <= rating ? "star.fill" : "star")
                    .foregroundStyle(.yellow)
                    .onTapGesture { rating = (rating == i) ? 0 : i }
            }
        }
    }
}
