import XCTest

// De punta a punta en el simulador: tocar paneles, cambiar de idioma, empezar un partido nuevo
// (que guarda el resultado en el almacén sellado) y verlo en Resultados.
final class ScoreboardUITests: XCTestCase {
    func testPlayChangeLanguageSaveAndListResult() {
        let app = XCUIApplication()
        app.launch()
        // The panel and the view inside it carry the same id: the first one is the panel.
        let left = app.descendants(matching: .any).matching(identifier: "team-left").firstMatch
        let right = app.descendants(matching: .any).matching(identifier: "team-right").firstMatch
        XCTAssertTrue(left.waitForExistence(timeout: 10))
        // Arranca de cero aunque otra pasada haya dejado un partido a medias.
        // A tap on the panel's points wins the point (the panel's centre can land on its − / + buttons).
        let leftPoints = app.staticTexts["points-left"], rightPoints = app.staticTexts["points-right"]
        for _ in 0..<3 { leftPoints.tap() }
        rightPoints.tap()
        XCTAssertEqual(app.staticTexts["points-left"].label, "40")
        XCTAssertEqual(app.staticTexts["points-right"].label, "15")

        app.buttons["lang-es"].tap()
        XCTAssertTrue(app.buttons["+ NUEVO"].waitForExistence(timeout: 5))
        XCTAssertEqual(app.staticTexts["points-left"].label, "40", "changing language keeps the match")

        app.buttons["+ NUEVO"].tap()
        let ok = app.buttons["Empezar partido nuevo"].firstMatch
        XCTAssertTrue(ok.waitForExistence(timeout: 5))
        ok.tap()
        let zero = expectation(for: NSPredicate(format: "label == '0'"), evaluatedWith: app.staticTexts["points-left"])
        if XCTWaiter().wait(for: [zero], timeout: 5) != .completed {
            XCTFail("the new match did not start; on screen: \(app.staticTexts.allElementsBoundByIndex.map(\.label))")
        }

        app.buttons["results-btn"].tap()
        XCTAssertTrue(app.buttons["Borrar"].firstMatch.waitForExistence(timeout: 5))
        app.buttons["lang-en"].firstMatch.tap()
    }
}
